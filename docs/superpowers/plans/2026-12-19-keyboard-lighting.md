# Foundation + keyboard lighting Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local HTML page, opened from a desktop shortcut, that connects to the MK1300 V2, shows its current
lighting, and saves effect, brightness, speed, direction and colour to the keyboard.

**Architecture:** `src/hid.js` wraps a WebHID device and refuses any report that is not on the
driver's allow-list. `src/drivers/ant-mk1300v2.js` holds pure encode/decode functions plus
`read`/`apply`. `src/app.js` wires a plain keyboard card in `index.html`. The final visual
design comes later, from a mockup in `D:\extra` (design doc, phase 3); this plan's page is
functional and plainly styled.

**Tech Stack:** Plain JavaScript (classic scripts), WebHID, `node --test` (Node v26 installed).

**Spec:** `docs/design.md`, with protocol notes in `docs/protocol/lighting.md`.

## Global Constraints

- "Plain JavaScript, no build step." Classic `<script>` files, not ES modules (Chrome blocks module scripts on `file://`).
- Each `src` file is an IIFE that sets `globalThis.ICTUS.<name>` and ends with `if (typeof module !== 'undefined') module.exports = api;` so `node --test` can `require` it. No DOM access at load time.
- ICTUS is a local HTML file opened from disk (`file://`), confirmed in phase 0 in Helium 159. No hosting, no server, no network, no dependencies (decided 2026-12-19; hosting may come later as a separate decision).
- Target browsers: any desktop Chromium browser with WebHID. On this PC: Helium 159 (daily browser) and Edge 159; Chrome is not installed, and Windows' `.html` default (Brave) is gone.
- "Only send commands that were observed from the vendor's own software"; values clamped to the vendor app's ranges; "never send firmware-update or bootloader commands"; `hid.js` refuses anything else.
- "Nothing is written until [Save to device] is pressed."
- Lighting offers exactly the vendor app's effects; effect numbers it does not offer are never sent. Effect 16 (per-key custom) is out of this plan.
- Raw captures stay in `captures/` (git-ignored). Only 64-byte vendor-interface packets may go into committed fixtures.
- Work on branch `keyboard-lighting`. Commit per task. Never push.
- Run all tests with: `node --test "tests/*.test.js"`.

## Review Focus

1. An unsolicited keyboard report starting `AA FA` (lighting changed with Fn keys) arrives while a command waits for its reply: it must not be taken as the reply. → Task 1 test `request skips earlier and unsolicited reports`, Task 3 test `isUnsolicited`.
2. Keyboard unplugged or silent during Save: the request fails within the timeout and the page stays usable. → Task 1 test `request times out`.
3. Save pressed twice quickly: commands go out strictly one at a time. → Task 1 test `concurrent requests are serialized`.
4. Out-of-range or malformed settings (later from a JSON profile, or a strange device reply): clamped or rejected before any byte is sent; a packet with stray bytes past its data is blocked. → Task 1 test `isAllowed rejects ... non-zero tail`, Task 3 tests `encodeLight clamps` and `encodeLight rejects`.
5. The user picks the wrong keyboard interface in the browser's device picker, or opens the page in Firefox: a clear message, no crash. → Task 4 tests `findCollection` and `supportMessage`.

---

### Task 1: Safe HID link

**Files:**
- Create: `src/hid.js`, `tests/fake-device.js`, `tests/hid.test.js`
- Modify: `docs/design.md` (status line only)

**Interfaces:**
- Produces:
  - `Report = { kind: 'output' | 'feature', reportId: number, data: Uint8Array }`
  - `Rule = { kind, reportId, length: number, prefix: number[], zeroFrom: number }`
  - `isAllowed(rules: Rule[], report: Report) -> boolean`: true only if some rule has the same kind and reportId, `data.length === length`, `data` starts with `prefix`, and every byte from index `zeroFrom` on is 0.
  - `class HidLink(device, { rules, isUnsolicited = () => false, timeoutMs = 1000 })` with `open()`, `close()`, `send(report) -> Promise<void>`, `request(report) -> Promise<Uint8Array>`.
  - Errors: `BlockedReportError`, `TimeoutError` (both `extends Error`, exported).
  - `tests/fake-device.js`: `class FakeDevice extends EventTarget` with `opened`, `sent: Report[]`, `open()`, `close()`, `sendReport(id, data)`, `sendFeatureReport(id, data)`, `reply(bytes: number[])` (dispatches an `inputreport` event with `reportId: 0` and `data: DataView`), and an optional `onSend(report)` hook tests use to auto-reply.

- [ ] **Step 1: Branch and commit the research so far**

Change `docs/design.md` line 3 to `Date: 2026-12-17. Status: approved 2026-12-19; phase 0 done.`, then:

```bash
git switch -c keyboard-lighting
git add .gitignore docs/ spike/ tools/
git commit -m "Add phase 0 spike, capture tools and protocol notes"
```

- [ ] **Step 2: Write the failing tests in `tests/hid.test.js`**

Use `node:test` and `node:assert/strict`. Rule under test: `{ kind: 'output', reportId: 0, length: 64, prefix: [0x06, 0x0A], zeroFrom: 2 }`.
- `isAllowed accepts a matching report`: 64 bytes starting `06 0A`, rest zero → `true`.
- `isAllowed rejects wrong prefix, length, kind, reportId or a non-zero tail`: five cases → each `false` (`06 0B…`; 63 bytes; kind `'feature'`; reportId 1; byte 40 = `0x01`).
- `send blocks a report not on the list`: `await assert.rejects(link.send(bad), BlockedReportError)` and `fake.sent.length === 0`.
- `request skips earlier and unsolicited reports`: `fake.reply([0x11])` before calling; `onSend` replies `[0xAA, 0xFA]` then `[0x06, 0x0A, 0x42]`; with `isUnsolicited: d => d[0] === 0xAA && d[1] === 0xFA` the result's first three bytes are `06 0A 42`.
- `request times out`: `timeoutMs: 50`, no reply → rejects with `TimeoutError`.
- `concurrent requests are serialized`: start two requests without awaiting; at the moment of the first reply `fake.sent.length === 1`; both resolve; `fake.sent.length === 2`.

- [ ] **Step 3: Run the tests and confirm they fail**

Run: `node --test "tests/*.test.js"` → FAIL, `Cannot find module '../src/hid.js'`.

- [ ] **Step 4: Implement `src/hid.js` and `tests/fake-device.js`**

`request` sends through `send` (so the guard always runs), ignores input reports received before the send, skips reports where `isUnsolicited` is true, and resolves with the first other report. Serialize with an internal promise chain so a failed request does not block later ones. `'output'` uses `device.sendReport`, `'feature'` uses `device.sendFeatureReport`.

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `node --test "tests/*.test.js"` → all PASS.

- [ ] **Step 6: Commit**

```bash
git add src/hid.js tests/fake-device.js tests/hid.test.js
git commit -m "Add HID link with allow-list guard"
```

---

### Task 2: Confirm the keyboard protocol by capture (gate, needs the user)

Nothing in Tasks 3–4 may be sent to the keyboard until this task confirms the bytes. If the
capture disagrees with `docs/protocol/lighting.md`, stop and revise Task 3.

**Files:**
- Create: `tools/mk1300_decode.py`, `tests/fixtures/mk1300v2-lighting.json`
- Modify: `docs/protocol/lighting.md`

**Interfaces:**
- Produces: `tests/fixtures/mk1300v2-lighting.json`: `[{ "t": number, "sent": "hex", "reply": "hex", "note": string, "expect": Settings | null }]` where `Settings` is defined in Task 3. `expect` is filled from the user's notes for each deliberate change.

- [ ] **Step 1: Check the keyboard's capture address**

Run: `& "$env:APPDATA\Wireshark\extcap\USBPcapCMD.exe" --extcap-interface \\.\USBPcap2 --extcap-config`
Expected: device 1 shows three "USB Input Device" children including "HID-compliant vendor-defined device". Device 2 is the laptop keyboard: never record it.

- [ ] **Step 2: Record (manual part: the user)**

Close the MK1300 app. Run `tools\capture.ps1 -Hub 2 -Device 1 -Name mk1300-lighting -Seconds 300` in the background, then start the MK1300 app (so its startup reads are recorded). The user, without typing on the MK1300, notes the starting settings, then with about 10 s between changes: brightness one step; speed one step; effect to Static; preset swatch `#F44E3B`; the Color checkbox off and on; effect to Stream, then left and right direction. The user writes down each change.

- [ ] **Step 3: Write `tools/mk1300_decode.py`**

Same style as `tools/orcus_decode.py`. Keep only 64-byte payloads (this drops the 8-byte keystroke reports): host-to-device packets starting `06`, each paired with the next 64-byte device-to-host report not starting `AA FA`. Print them in order with times. With `--fixture <path>`, write the JSON above for commands `0A`, `0B` and `16`.

- [ ] **Step 4: Check the capture against the notes**

Expected: every `0B` packet is `06 0B 0B 00 00 01 00 <effect> <brightness> <speed> <direction> <colour flag> 00 <H> <S> <V>` followed by zeros. The `0A` reply holds the same 11 fields from byte 5. List any other command the app sends at startup in `docs/protocol/lighting.md`. If any of them must come before lighting commands, stop and update this plan.

- [ ] **Step 5: Write the fixture, fill in `expect` from the user's notes, update the doc**

Fill `expect` only where the user's notes give every field (for example the brightness and speed steps). Effect changes are `null`: the app writes back the values the keyboard stored for that effect, which the notes do not show. In `docs/protocol/lighting.md`, change "unconfirmed until captured" to "confirmed by capture" with the date for each confirmed item, and add what the keyboard replies to a `0B`.

- [ ] **Step 6: Commit**

```bash
git add tools/mk1300_decode.py tests/fixtures/mk1300v2-lighting.json docs/protocol/lighting.md
git commit -m "Confirm MK1300 V2 lighting protocol from capture"
```

---

### Task 3: Keyboard driver

**Files:**
- Create: `src/drivers/ant-mk1300v2.js`, `tests/ant-mk1300v2.test.js`

**Interfaces:**
- Consumes: `isAllowed`, `HidLink.request` (Task 1); fixture (Task 2).
- Produces (`globalThis.ICTUS.drivers.mk1300v2`):
  - `match = { vendorId: 0x36AE, productId: 0xFE9C, usagePage: 0xFF00, usage: 0x0002 }`
  - `effects: { value, name, brightness: bool, speed: bool, color: bool, direction: null | 'left-right' | 'up-down' }[]`, values 0–15 in this order and with these names: Off, Static, Breathing, Spin, Spectrum, Stream, Bloom, Wave, Cross, Rain, Meteor, Ripple, Ripple (stay lit), Light on press, Grid, Tide. Flags: brightness on all but 0; speed on all but 0 and 1; color on 1, 2, 5, 7, 8, 9, 11, 12, 13, 14, 15; direction `'left-right'` on 5, `'up-down'` on 7.
  - `defaults: Settings = { effect: 1, brightness: 3, speed: 1, direction: 0, colorOn: true, color: '#F44E3B' }`
  - `Settings = { effect: int, brightness: 0–4, speed: 0–4, direction: 0|1, colorOn: bool, color: '#rrggbb' }`
  - `rules: Rule[]`: read `{ kind: 'output', reportId: 0, length: 64, prefix: [0x06, 0x0A], zeroFrom: 2 }`; write `{ kind: 'output', reportId: 0, length: 64, prefix: [0x06, 0x0B, 0x0B, 0x00, 0x00, 0x01, 0x00], zeroFrom: 16 }`.
  - `hexToHsvBytes(hex) -> [h, s, v]` with `h = floor(hueDeg / 360 * 255)`, `s = floor(sat01 * 255)`, `v = floor(val01 * 255)`; `hsvBytesToHex(h, s, v) -> '#rrggbb'` (lowercase).
  - `encodeLight(settings) -> Uint8Array(64)`, `encodeReadLight() -> Uint8Array(64)`, `decodeLight(reply: Uint8Array) -> Settings` (fields from reply bytes 7–15, as in the layout above).
  - `isUnsolicited(data) -> boolean` (`AA FA` prefix).
  - `read(link) -> Promise<Settings>`, `apply(link, settings) -> Promise<Uint8Array>` (each one `link.request`).

- [ ] **Step 1: Write the failing tests in `tests/ant-mk1300v2.test.js`**

- `hexToHsvBytes`: `#FF0000 → [0,255,255]`, `#00FF00 → [85,255,255]`, `#0000FF → [170,255,255]`, `#000000 → [0,0,0]`, `#FFFFFF → [0,0,255]`.
- `hsvBytesToHex`: `(0,255,255) → '#ff0000'`, `(85,255,255) → '#00ff00'`, `(170,255,255) → '#0000ff'`.
- `encodeLight layout`: `{ effect: 5, brightness: 2, speed: 3, direction: 1, colorOn: true, color: '#0000FF' }` → first 16 bytes `06 0B 0B 00 00 01 00 05 02 03 01 01 00 AA FF FF`, bytes 16–63 zero.
- `encodeLight forces colour flag off for effect 0`: byte 11 is `0`.
- `encodeLight clamps`: brightness 9 → byte 8 = `4`; speed -2 → byte 9 = `0`; direction 5 → byte 10 = `1`.
- `encodeLight rejects`: effect 16, effect 99 and color `'red'` each throw `RangeError`.
- `every encoded packet passes the allow-list`: for each effect, `isAllowed(rules, { kind: 'output', reportId: 0, data: encodeLight({...defaults, effect}) })` is `true`; same for `encodeReadLight()`.
- `decodeLight reads bytes 7–15`: reply with bytes 5–15 `01 00 07 04 02 00 01 00 00 FF FF` → `{ effect: 7, brightness: 4, speed: 2, direction: 0, colorOn: true, color: '#ff0000' }`.
- `isUnsolicited`: `[0xAA, 0xFA, …]` → `true`; `[0x06, 0x0A, …]` → `false`.
- `fixture: captured packets pass the allow-list`: every fixture entry whose command (byte 1) is `0A` or `0B` passes `isAllowed(rules, …)`. (`16` entries are the vendor app's per-effect reads; the driver never sends them.)
- `fixture: encodeLight(expect) matches captured bytes`: for each entry with non-null `expect`, bytes 0–12 equal `sent`, and bytes 13–15 are each within 3 of `sent` (the vendor picker rounds through whole percentages).
- `read and apply use one request each`: with a `FakeDevice` whose `onSend` replies with the decodeLight reply above, `await read(link)` returns that object and `fake.sent.length === 1`.

- [ ] **Step 2: Run and confirm failure**

Run: `node --test "tests/*.test.js"` → FAIL, module not found.

- [ ] **Step 3: Implement `src/drivers/ant-mk1300v2.js`**

Clamp with `Math.min(max, Math.max(0, Math.round(n)))`; a non-finite number throws `RangeError`.

- [ ] **Step 4: Run and confirm all tests pass**

Run: `node --test "tests/*.test.js"` → all PASS.

- [ ] **Step 5: Commit**

```bash
git add src/drivers/ant-mk1300v2.js tests/ant-mk1300v2.test.js
git commit -m "Add MK1300 V2 lighting driver"
```

---

### Task 4: Keyboard card on the page, first live write (needs the user)

**Files:**
- Create: `index.html`, `src/app.js`, `src/style.css`, `tests/app.test.js`
- Modify: `README.md`, `docs/design.md`

**Interfaces:**
- Consumes: `HidLink` (Task 1), `ICTUS.drivers.mk1300v2` (Task 3).
- Produces (`globalThis.ICTUS.app`): `supportMessage(nav, isSecure) -> string | null`; `findCollection(device, match) -> HIDCollectionInfo | null`. DOM wiring runs only when `document` exists.

- [ ] **Step 1: Write the failing tests in `tests/app.test.js`**

- `supportMessage`: `({}, true)` → `'ICTUS needs a desktop Chromium browser with WebHID, such as Chrome, Edge or Helium.'`; `({ hid: {} }, false)` → `'Open this page from a file or localhost, not a plain http address.'`; `({ hid: {} }, true)` → `null`.
- `findCollection`: a device whose collections are `[{usagePage: 0x01, usage: 0x0C}, {usagePage: 0x0C, usage: 0x01}]` (the "SDMulti" interface from phase 0) → `null`; one with `{usagePage: 0xFF00, usage: 0x0002}` → that collection.

- [ ] **Step 2: Run and confirm failure**

Run: `node --test "tests/*.test.js"` → FAIL, module not found.

- [ ] **Step 3: Implement `index.html`, `src/app.js`, `src/style.css`**

`index.html` loads `src/hid.js`, `src/drivers/ant-mk1300v2.js`, `src/app.js` with classic `<script>` tags. Keyboard card: **Connect** button, status line, effect `<select>` (from `effects`), brightness and speed `<input type="range" min="0" max="4">`, direction `<select>` (Left/Right or Up/Down, shown only when the effect has one), **Color** checkbox and `<input type="color">` (shown only when the effect has `color`), **Save to device** button (disabled until connected). Controls hide per the effect's flags.
- Connect: `navigator.hid.requestDevice({ filters: [match] })`, `findCollection` (on `null` show `'That is not the keyboard's settings interface. Pick "Gaming Keyboard".'`), `HidLink.open`, then `read` and fill the controls. If `read` fails, fill `defaults` and say so.
- Save: `apply` the current controls; on success `'Saved.'`; on any error show its message and keep the controls usable.
- `navigator.hid` `disconnect` event for this device: status `'Keyboard disconnected.'` and Save disabled.
- Plain `src/style.css`: system font, one column, readable spacing. No final design work here.

- [ ] **Step 4: Run all tests and confirm they pass**

Run: `node --test "tests/*.test.js"` → all PASS.

- [ ] **Step 4b: Desktop shortcut**

Create `ICTUS.lnk` on the user's desktop with PowerShell (`WScript.Shell` `CreateShortcut`): target `C:\Users\singh\AppData\Local\imput\Helium\Application\chrome.exe` (Helium), arguments `"file:///D:/ICTUS/index.html"`, working directory `D:\ICTUS`. It is local to this PC and not committed. Verify: `(New-Object -ComObject WScript.Shell).CreateShortcut("$([Environment]::GetFolderPath('Desktop'))\ICTUS.lnk").Arguments` prints the file URL. If Helium's path ever changes, point the shortcut at Edge (`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`) instead.

- [ ] **Step 5: First live write (manual part: the user)**

With the MK1300 app closed: open ICTUS from the desktop shortcut (Step 4b); Connect; check the controls match what the keyboard shows; move brightness one step; Save. Expected: the keyboard's brightness changes and the page says `Saved.`. Then try one effect, one colour and one direction change. Then unplug the keyboard with the page open → `Keyboard disconnected.`

- [ ] **Step 6: Persistence check (manual part: the user)**

Replug the keyboard and reboot. Expected: the saved lighting is still there. If it is not, stop: the keyboard needs a separate save command, which must be found by capture first.

- [ ] **Step 7: Update the docs**

`README.md`: status line to `Status: keyboard lighting works. Mouse in progress.`; the MK1300 row's status to `Lighting`; under "How it works", say ICTUS is a local HTML file you open from disk in a desktop Chromium browser (Chrome, Edge or similar), nothing to host or install. `docs/design.md`: note the phase 1 keyboard lighting result and the persistence check outcome.

- [ ] **Step 8: Commit**

```bash
git add index.html src/app.js src/style.css tests/app.test.js README.md docs/design.md
git commit -m "Add keyboard lighting page"
```

---

## Not in this plan (next plans)

1. Mouse lighting: map `0x001C`/`0x0033` and the rest with labelled captures, then a driver with an address-range guard (`docs/protocol/orcus.md`).
2. Visual design: mockup in `D:\extra`, shown to the user before the real page styling.
3. Sync lighting, DPI, buttons, macros, profiles (JSON/localStorage), per-key custom lighting.
