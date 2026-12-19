# Per-key Lighting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add "Custom lighting" (effect 16) to the MK1300 V2 page: read every key's colour, paint keys on the drawing, and save only the changed keys.

**Architecture:** The driver gains the per-key commands (read `13`, write one key `14`) and effect 16; the allow-list learns to require zero bytes inside a packet. `layout.js` gives each drawn key its grid number; `effects.js` draws effect 16 from per-key colours. `app.js` gets pure helpers (which keys changed, what Save sends, what the status says) and wires a paint mode on the existing drawing (`preview.js`).

**Tech Stack:** Plain browser JS (classic IIFE scripts setting `globalThis.ICTUS`, `module.exports` footer for tests), WebHID, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-19-per-key-lighting-design.md`

## Global Constraints

- Work on branch `per-key-lighting`. Commit per task. **Never push.**
- Tests: `node --test "tests/*.test.js"`; all green at the end of every task.
- Only commands seen in recordings: `06 13 3A <offset lo> <offset hi>` then zeros (offsets 0, 56, … 336); `06 14 03 <3·index lo> <3·index hi> 00 00 00 R G B` then zeros; the existing `0A`, `0B`, `16`. Never `06 12`, `06 0F …`, command `5A`.
- Nothing is written to the keyboard until Save. Reads are fine.
- Key colours are read once, at Connect (as the vendor app does at start-up), not again when Custom lighting is picked. *(Ruling: the spec says picking reads them; reading earlier gives the same colours unless something else changed them meanwhile, and keeps painting instant.)*
- The switch to effect 16 is the ordinary `encodeLight` write of effect 16's settings as read by `readEffect(16)` (direction `01`, colour index `00`, the values the app's own `setLightConfig` sends). *(Ruling: the spec's "record as read" is met by its values; bytes 10 and 12 follow ICTUS's existing write, which the keyboard ignores or the app also sends.)*
- Save order: the `0B` effect write first when its bytes differ from what the keyboard holds, then one `14` per changed key, in index order.
- The bytes strip shows the first packet Save will send and how many follow. *(Ruling: the spec says "the first key's packet"; when the effect switch goes first, that packet is the `0B`, and showing it is the honest reading.)*
- Page copy (exact): effect name `Custom lighting`; colour note `Pick a colour, then click or drag across keys on the drawing.`; Off swatch name `Off (key dark)`; button `Fill all keys`; drawing label in paint mode `Key colours. Arrow keys move between keys; Space paints the key with the chosen colour.`
- Colours are stored as lowercase `#rrggbb` strings in arrays of 126 (one per grid slot; slots no key uses stay as read).
- Raw captures are never committed; fixtures hold only `06 …`/`AA …` packets.
- **Gate before Task 1:** the user unplugs and replugs the keyboard and confirms the per-key colours from the 2026-12-19 recording come back. If they do not, stop: the feature cannot stay on the keyboard.

## Review Focus

1. A save that fails part-way (unplug, timeout) must say how many keys were saved, and the page must treat only the confirmed keys as saved, so Save again sends the rest. (Tests in Task 1 and Task 3.)
2. Connecting while the keyboard is already on Custom lighting must show its real key colours, not Static's settings (16 is now offered). (Test in Task 3.)
3. Painting a key with the colour it already holds, or back to it, must leave nothing to save; colour case must not matter. (Test in Task 3.)
4. A `13` reply for another offset or command must be rejected, never stored at the wrong keys. (Test in Task 1.)
5. A drag that leaves the drawing, or a button released outside it, must stop painting. (Browser check in Task 4.)

---

### Task 1: Driver: Custom lighting and the per-key commands

**Files:**
- Modify: `src/hid.js`, `src/drivers/ant-mk1300v2.js`, `tools/mk1300_decode.py`
- Create: `tests/fixtures/mk1300v2-perkey.json`
- Test: `tests/hid.test.js`, `tests/ant-mk1300v2.test.js`, `tests/app.test.js` (existing tests that used 16 as "not offered")

**Interfaces:**
- Produces (driver): effect 16 `{ value: 16, name: 'Custom lighting', brightness: false, speed: false, color: false, maxSpeed: 4, perKey: true }` (every other effect `perKey: false`); `KEY_SLOTS = 126`; `encodeReadKeyColours(offset: number) → Uint8Array`; `readKeyColours(link) → Promise<string[126]>`; `encodeKeyColour(index: number, hex: string) → Uint8Array`; `setKeyColours(link, writes: {index, colour}[], onConfirmed?: (write) => void) → Promise<number>` (rejects with an `Error` carrying `.saved`, the count confirmed before the failure).
- Produces (hid): rules may carry `zeroAt: number[]`, byte positions that must be 0.

- [ ] **Step 1: Write the failing tests**
  - `hid.test.js` › `isAllowed honours zeroAt`: a rule `{kind:'output', reportId:0, length:64, prefix:[6,0x14,3], zeroAt:[5,6,7], zeroFrom:11}` admits `06 14 03 C0 00 00 00 00 08 0C FE` and refuses the same packet with byte 6 = 1.
  - `ant-mk1300v2.test.js`:
    - `effects carry the Ant Esports app's names` now ends `…'Sudoku', 'Tide', 'Custom lighting'` (17 names); `only Custom lighting is per-key`.
    - `encodeLight rejects` uses effects 17 and 99 (16 is now valid); `encodeLight` of effect 16 sends colour flag 0.
    - `encodeReadKeyColours(56)` equals `06 13 3A 38 00` then 59 zeros; offsets 5 and 392 throw `RangeError`.
    - `encodeKeyColour(64, '#080CFE')` equals `06 14 03 C0 00 00 00 00 08 0C FE` then zeros; index 126, -1, 1.5 throw `RangeError`.
    - `fixture: the vendor app's key writes match encodeKeyColour` (every `14` entry: index = (sent[3] | sent[4] << 8) / 3, colour from sent[8..10]).
    - `fixture: per-key packets pass the allow-list`.
    - `readKeyColours reads 7 pieces and places each colour at 3 × index`: a fake keyboard answering `AA 13 3A <offset>` + data, with `08 0C FE` at data byte 192 (reply offset 168, reply bytes 32–34); result length 126, `[64] === '#080cfe'`, `[0] === '#000000'`; sent offsets `[0,56,112,168,224,280,336]`.
    - `readKeyColours rejects a reply for another offset`.
    - `setKeyColours sends one 14 per write and counts confirmations`; `setKeyColours rejects a reply that does not echo the key, with .saved = writes confirmed before it`.
    - `readCurrent stops after 0A when the keyboard is on an effect ICTUS does not offer` now uses effect 17.
  - `app.test.js`: the `connectSettings` "effect ICTUS does not offer" test now uses 17.
- [ ] **Step 2:** Run `node --test "tests/*.test.js"`. Expected: the new tests FAIL (missing functions, 16 names), nothing else.
- [ ] **Step 3: Fixture.** Add `--commands 13,14` (hex list; default `0a,0b,16`) to `tools/mk1300_decode.py`'s `--fixture`. Build `tests/fixtures/mk1300v2-perkey.json` from `captures/mk1300-lighting.pcap` (the 7 `13` reads) plus `captures/mk1300-perkey-remap-macro.pcap` (the 11 `14` writes): run the decoder on each with `--commands 13` and `--commands 14`, then join the two lists.
- [ ] **Step 4: Implement** `zeroAt` in `isAllowed`; in the driver: effect 16, `perKey`, the functions above, and two rules: `{prefix:[6,0x13,0x3A], zeroFrom:5}` and `{prefix:[6,0x14,3], zeroAt:[5,6,7], zeroFrom:11}`. `readKeyColours` checks each reply is `AA 13 3A` with the offset echoed (bytes 3–4), concatenates bytes 8–63, and reads colour i at 3i. `setKeyColours` checks `AA 14 01`, bytes 3–4 and 8–10 echoed.
- [ ] **Step 5:** Run the suite. Expected: all PASS.
- [ ] **Step 6:** Copy the driver to `D:\extra\ictus-mockup\js\` and commit: `git add src/hid.js src/drivers/ant-mk1300v2.js tools/mk1300_decode.py tests/ && git commit -m "Add per-key colour commands and the Custom lighting effect"`.

### Task 2: Grid numbers on the drawing, and drawing effect 16

**Files:**
- Modify: `src/layout.js`, `src/effects.js`
- Test: `tests/preview-parts.test.js`

**Interfaces:**
- Produces: every layout key has `index` (grid number); `effects.sample(16, key, t, ctx)` reads `ctx.keys` (string[126]) at `key.index`.

- [ ] **Step 1: Write the failing tests** in `preview-parts.test.js`:
  - `every key has a unique grid number, row by row`: 104 unique; `Math.floor(index / 21)` equals the key's drawn row (rank of its `y`).
  - `grid numbers match the keyboard's own`: Escape 0, F1 1, PrintScreen 13, ScrollLock 14, Pause 15, Backquote 21, Digit1 22, KeyA 64, KeyM 92, NumpadEnter 104, Space 111, Numpad0 123, NumpadDecimal 124.
  - `Custom lighting draws each key in its own colour`: `ctx.keys[64] = '#ff0000'` → `{ rgb: [1,0,0], i: 1 }` for KeyA; `'#800000'` → rgb `[1,0,0]`, i ≈ 0.502; `'#000000'` → i 0; no `ctx.keys` → i 0.
- [ ] **Step 2:** Run the suite. Expected: the three FAIL.
- [ ] **Step 3: Implement.** In `layout.js`, after the keys are built, set `index` from this list, which is in the file's key order (derived 2026-12-19 by matching the vendor device file row by row; all 104 pairs checked): `0–15, 21–41, 42–62, 63–74, 76, 80, 81, 82, 84, 86–95, 97, 99, 101–104, 105, 106, 107, 111, 115–121, 123, 124`. Update the header comment: grid numbers are the keyboard's own key numbering. In `effects.js`, effect 16: colour = `ctx.keys?.[k.index]`, `i` = its largest channel, `rgb` = channels divided by that (black: i 0).
- [ ] **Step 4:** Run the suite. Expected: all PASS.
- [ ] **Step 5:** Commit: `git add src/layout.js src/effects.js tests/preview-parts.test.js && git commit -m "Number the drawn keys like the keyboard and draw Custom lighting"`.

### Task 3: Page helpers for per-key colours

**Files:**
- Modify: `src/app.js` (pure helpers and exports only)
- Test: `tests/app.test.js`

**Interfaces:**
- Consumes: Task 1's driver functions; Task 2's `key.index`.
- Produces: `connectSettings(kb, link)` → `{ settings, colourRead, offered, keys: string[126] }` (keys read after the lighting reads); `controlState` for perKey effects; `keyWrites(stored: string[]|null, painted: string[]) → {index, colour}[]` (ascending; case-insensitive; `stored` null means all black); `paintKeys(keys: string[], indexes: number[], colour: string) → string[]`; `isDirty(kb, held, shown, stored = null)`; `packetsToSend(kb, held, shown, stored) → Uint8Array[]` (send order); `saveMessage({ switched, total, saved, error }) → string`.

- [ ] **Step 1: Write the failing tests:**
  - `connectSettings` (both existing tests): also expects `keys` of length 126 and seven `13` reads after the lighting reads; the fake keyboard answers `13`. New: `connectSettings shows Custom lighting when the keyboard is on it` (effect 16: `offered` true, `settings.effect` 16).
  - `controlState for Custom lighting`: brightness `{on:false, note:'Custom lighting has no brightness setting.'}`, speed `{on:false, note:'Custom lighting has no speed setting.'}`, colour `{on:true, note:'Pick a colour, then click or drag across keys on the drawing.'}`.
  - `keyWrites lists only keys whose colour changed, ignoring case`; `keyWrites with nothing stored writes every lit key`; `painting a key back to its stored colour leaves nothing to write`.
  - `paintKeys returns a new array and never touches other slots`.
  - `isDirty: Custom lighting with a painted key is dirty; with none it is not` (held on 16, same bytes).
  - `packetsToSend: the effect switch first, then keys in index order` (held on effect 1, shown on 16 with keys 64 and 0 painted → `0B`, `14` for 0, `14` for 64); `nothing when nothing changed`.
  - `saveMessage` exact copy: `{switched:false,total:0,saved:0}` → `Saved. The keyboard confirmed it.`; `{switched:true,total:12,saved:12}` → `Switched to Custom lighting and saved 12 keys. The keyboard confirmed each.`; `{switched:false,total:1,saved:1}` → `Saved 1 key. The keyboard confirmed it.`; `{switched:false,total:12,saved:5,error:'No reply from the device within 1000 ms'}` → `Saved 5 of 12 keys, then: No reply from the device within 1000 ms. Save again to send the rest.`; `{switched:false,total:12,saved:0,error:'x'}` → `Not saved: x`.
- [ ] **Step 2:** Run the suite. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement the helpers and export them.
- [ ] **Step 4:** Run the suite. Expected: all PASS.
- [ ] **Step 5:** Commit: `git add src/app.js tests/app.test.js && git commit -m "Add the page helpers for per-key colours"`.

### Task 4: Paint on the drawing and save

**Files:**
- Modify: `src/preview.js`, `src/app.js` (DOM part), `index.html`, `src/style.css`
- Verify: the scratchpad browser check (`ui-check.js`), extended

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces (preview): `keyAt(clientX, clientY) → key|null` (via the caps SVG's `getScreenCTM().inverse()`); `setPaintMode(on: boolean, onPaint: (key) => void)`; `draw()` passes `keys: settings.keys` in `ctx`.

- [ ] **Step 1: Preview paint mode.** On: `#kb` gets `tabindex=0`, `role=application`, the paint-mode label (Global Constraints), class `is-painting`. Pointer: `pointerdown` on `#kb` paints `keyAt`, `pointermove` with a button held paints each newly entered key once, `pointerup`/`pointercancel` on `window` stop. Keys: arrows move a focus key (class `is-focus` on its cap) to the nearest key whose centre lies in that direction (smallest `primary + 2 × sideways` distance); Space and Enter paint it; all four arrows, Space and Enter `preventDefault`. A visually hidden live region `#kb-live` announces `<legend or code>, <colour>` after each paint. Off: restore `role=img`, remove tabindex and focus.
- [ ] **Step 2: Markup and styles.** `index.html`: `#kb-live` after `#kb`; `<button class="btn btn--secondary" id="fill-all" type="button" hidden>Fill all keys</button>` at the end of `#colour-body`; `id="bytes-rest"` on `.bytes__rest`. `build()` adds an Off swatch (`#000000`, name `Off (key dark)`, class `swatch--off`), hidden unless painting. CSS: focus ring on `.cap.is-focus .cap__top`, `cursor: crosshair` on `.kb.is-painting`, the Off swatch drawn dark with a diagonal line, `#kb:focus-visible` outline.
- [ ] **Step 3: Wire `app.js`.** State `storedKeys` (from Connect, updated per confirmed key) and `brush` (starts `#F44E3B`). Every `shown` carries `keys`. Picking effect 16 keeps `shown.keys`. In Custom lighting: hide the Use this colour switch, show Off and Fill all keys, swatches and custom picker set `brush` (not `shown.color`), `v-colour` shows the brush, paint mode on while connected. Save: `kb.apply` when `packetsToSend` starts with `0B`, then `kb.setKeyColours` with `keyWrites(storedKeys, shown.keys)`, updating `storedKeys` per confirmation; status from `saveMessage`. Discard restores `held` and `keys` from `storedKeys`. The bytes strip shows `packetsToSend(...)[0]` (or the current `encodeLight` when nothing is pending), labels for a `14` packet `{0:'Prefix',1:'Command',2:'Length',3:'Key ×3',4:'Key ×3 (high)',8:'Red',9:'Green',10:'Blue'}`, and `#bytes-rest` reads `+ 48 zero bytes` or `+ 48 zero bytes, then N more packets`.
- [ ] **Step 4: Browser check.** Extend the scratchpad `ui-check.js`: the fake keyboard answers `13` (stored colours, Esc red) and `14` (echo). Steps: Connect (sent: `0A`, `16`, seven `13`); pick Custom lighting (`16` for effect 16); click Esc; drag from Q to T; Tab to the drawing, ArrowRight, Space; Fill all keys with Off; pick blue and paint A; Save. Expected: Save sends `0B` with effect `10` first, then one `14` per changed key in index order; status `Switched to Custom lighting and saved N keys. The keyboard confirmed each.`; a drag released outside the drawing stops painting; axe 0 violations; no sideways scroll at 1440/1024/768/390/320; no console errors or outside requests. Screenshot the painted board to `D:\extra\ictus-ui-shots\`.
- [ ] **Step 5:** Run the suite; commit: `git add src/preview.js src/app.js index.html src/style.css && git commit -m "Paint key colours on the drawing and save them"`.

### Task 5: Docs and the live test

**Files:**
- Modify: `README.md`, `docs/design.md`

- [ ] **Step 1:** `docs/design.md`: a dated paragraph "Keyboard scope (2026-12-19)": lighting only (built-in effects and per-key colours); key binds and macros dropped for the keyboard by the user; their protocol notes stay in `docs/protocol/lighting.md`. `README.md`: the MK1300 row says `Lighting (effects and per-key colours)`; Planned features say remaps and macros are for the mouse.
- [ ] **Step 2: Live test (the user).** Reload ICTUS, Connect, pick Custom lighting, paint a few keys and Fill all, Save, check the keyboard; unplug and replug, check the keys again; switch back to an effect and Save. Expected: the keyboard matches the drawing each time, and the colours survive the replug.
- [ ] **Step 3:** Commit: `git add README.md docs/design.md && git commit -m "Record the keyboard's lighting-only scope and per-key colours"`.
