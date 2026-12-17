# Peripheral Panel: design

Date: 2026-12-17. Status: draft, waiting for the user's approval.
Project folder: `D:\ICTUS` (git repo, no commits yet).

## Intent

The user has a wired **Ant Esports MK1300 V2** keyboard and a wired **Cosmic Byte Orcus** mouse,
from two different companies, each with its own Windows app for RGB and button settings. They
want one place to configure both, and to stop depending on either vendor app.

Success: both vendor apps uninstalled, and every setting the user cares about (RGB, button
mapping, DPI and similar) set from one web page, with **nothing running in the background**.

## Goals

- A single web page, opened in Chrome or Edge, that connects to both devices over WebHID.
- Per device, expose every setting the device can **store in its own memory**: lighting effect,
  colour, brightness, speed; button remaps and macros; DPI stages, polling rate (mouse); whatever
  else the captures reveal.
- A "sync" control that applies one colour/effect to both devices at once (using each
  device's built-in effects, so it keeps working after the page is closed).
- Save and load named profiles as JSON (download/upload), plus remember the last state in
  `localStorage`.
- Configure, click save, close the page: settings persist on the devices across reboots and PCs.

*(My call, since must-haves are not yet stated)* Order of work per device: lighting, then DPI
(mouse), then button remaps, then macros. Each lands as soon as it works, so the most-used
settings are usable first.

## Non-goals

- Per-game automatic profile switching (needs a background process; user rejected that).
- Animations that run in lockstep across both devices, music/screen-reactive lighting.
- Remaps the device firmware cannot store (OS-level remapping).
- Supporting other devices. The driver layout should make adding one possible, nothing more.
- Firmware updates.

## Anti-goals (a failure even if it works)

- Anything that must keep running for settings to hold.
- Sending any command that was not observed in captures of the vendor app. In particular,
  never send bootloader, firmware-flash or "factory reset to DFU" style commands. A bricked
  keyboard or mouse is the worst outcome.
- Needing an account, internet connection or install for daily use.

## Constraints and known facts

- OS: Windows 11. Browser: Chrome or Edge (WebHID is Chromium-only).
- WebHID blocks top-level HID collections with protected usages (keyboard, mouse). Only the
  devices' **vendor-defined** collections are usable. Windows enumeration on 2026-12-17 showed:
  - `36AE:FE9C` = **keyboard (MK1300 V2)**, confirmed from the vendor app's own device filter.
    Interface MI_02 is vendor-defined (usage page `0xFF00`, usage `2`).
  - `30FA:1440` = by elimination the **mouse (Orcus)**: interface MI_01 has two vendor-defined
    collections (COL03, COL04). Whether Chrome can use them is **unverified**: phase 0 checks.
- **Keyboard: already proven over WebHID.** The installed MK1300 V2 Keyboard Software
  (`%LOCALAPPDATA%\Programs\MK1300 V2 Keyboard Software`) is an Electron wrapper around a
  static Next.js web app that calls `navigator.hid.requestDevice` with
  `{vendorId: 0x36AE, productId: 0xFE9C, usagePage: 0xFF00, usage: 2}` (it also lists `0xFE12`,
  another model). Its protocol logic is readable (minified) JavaScript in
  `resources/app/build/_next/static/chunks/`. So the keyboard protocol comes from reading that
  code, not from USB captures. We write our own driver from what we learn; we do not copy the
  vendor's code. The app also ships firmware images (`build/*.bin`) and a flashing path: those
  commands are on the never-send list.
- Neither device is supported by OpenRGB (no device entry or request found). No public protocol
  documentation exists.
- **Mouse:** the Cosmic Byte app (installed 2026-12-17 at `C:\Program Files (x86)\Cosmic Byte`,
  "Gaming Mouse 3.0.exe", the 825-sensor build dated 2023-05-09) is a native Windows program. It
  talks to the mouse with HID **feature reports** (`HidD_SetFeature` / `HidD_GetFeature`), which
  WebHID also supports (`sendFeatureReport` / `receiveFeatureReport`). Its protocol is not
  readable from the program, so it is reverse-engineered by capturing the app's USB traffic
  (Wireshark + USBPcap). Its `skins\config\config.ini` shows the feature set to capture: 4
  onboard profiles (Office, Game I–III), 7 remappable buttons (left, middle, right, forward,
  back, DPI+, DPI−, plus "Fire" and LED-switch functions), DPI stages each with its own RGB
  colour, lighting modes, and macros.
- Orcus listings disagree on sensor (725 vs 825) and DPI range; the real values come from the
  vendor app's UI and captures, not listings.
- WebHID needs a secure context. Whether opening `index.html` from disk (`file://`) works is
  checked in phase 0; fallback is a short-lived local server started only while configuring
  (e.g. `python -m http.server`). Public hosting (e.g. GitHub Pages) only if the user later asks.

## Approaches considered

1. **Web page over WebHID** (chosen by the user). Nothing installed, nothing in the background,
   works on any PC with Chrome. Limited to what the devices store onboard; can only reach
   vendor-defined collections.
2. **Tray app** (native, e.g. C#/.NET with HidSharp or Python with hidapi). Can do everything
   including per-game profiles and OS-level remaps, but must keep running, which is what the
   user wants to escape.
3. **OpenRGB plus a remap tool**. Rejected: OpenRGB does not support either device, and it is
   itself a background app.

The user picked (1) because it is easy to use and manageable without a background app.

## How it gets built

### Phase 0: feasibility spike (throwaway)

A bare page that calls `navigator.hid.requestDevice` for each VID:PID, lists every collection
(usage page, usage, report IDs, report sizes from `device.collections`), opens the device and
reports whether `open()` succeeds and which collections are exposed. Also tests `file://` vs
`localhost`. It sends **nothing** to the devices (nothing has been captured yet); the first write
test happens after phase 1, using one harmless captured command such as a brightness step.
**Exit:** for each device, either "vendor collection reachable" or "blocked". If a
device is blocked, stop and come back to the user: the web approach does not work for it.

### Phase 1: protocol capture

**Keyboard:** read the vendor app's JavaScript (find the HID send/receive layer, then each
feature's packet builder), write `docs/protocol/mk1300v2.md`, and confirm one harmless command
(e.g. a brightness step) from a test page in Chrome.

**Mouse** (or the keyboard, for anything the code leaves unclear): with the vendor app
installed and Wireshark + USBPcap recording:
change one setting at a time (each effect, each colour, brightness steps, speed steps, each DPI
stage, polling rate, each button remap type, a short macro, profile switch, "apply/save") and
note what was changed and when, so each packet can be tied to an action. Write findings to
`docs/protocol/<device>.md`: report IDs, packet layout, checksums if any, the
init/commit sequence, and whether the device answers reads (so the page can show current
settings). Keep the raw `.pcapng` files in `captures/` (git-ignored if large).

Phase 1 decides the final feature list: the page exposes only what the protocol supports.
For each feature, also test whether it survives **closing the vendor app and replugging the
device**; a feature that only works while the app is open is app-emulated and out of scope.

### Phase 2: drivers

Plain JavaScript, no build step. *(Builder's call)* Classic `<script>` files, not ES modules:
Chrome blocks module scripts on `file://`. Each file ends with a small
`if (typeof module !== 'undefined') module.exports = ...` footer so `node --test` can load it.

```
index.html
src/app.js            UI wiring
src/hid.js            WebHID wrapper: request, open, send/receive feature/output reports, timeouts
src/drivers/ant-mk1300v2.js
src/drivers/cosmicbyte-orcus.js
src/profiles.js       JSON import/export, localStorage
tests/                node --test, one file per driver
docs/protocol/        capture notes
```

Each driver exports the same shape:

- `match`: vendorId, productId, and the usage page/usage of the collection to use.
- `capabilities`: what the UI should show (effects list, colour zones, DPI range and step, number
  of DPI stages, remappable buttons, macro limits, polling rates).
- Pure **encode** functions: settings object → array of report byte arrays. No I/O, so they are
  unit-tested against byte sequences taken from the captures.
- `apply(device, settings)` and, if the device supports reads, `read(device)`.
- An allow-list of the command bytes it may ever send; `hid.js` refuses anything else.

*(Builder's calls on safety)* The "only observed commands" rule is per command: a captured
command may carry new values (any colour, any DPI), but values are clamped to the ranges the
vendor app itself offers, and any memory write goes only to addresses seen in captures. Left
click can never be remapped. The vendor apps stay installed (unused) until the page has been
verified on both devices, so there is always a way back.

### Phase 3: the page

One screen, two device cards side by side (keyboard, mouse), each with a Connect button and
status. Tabs per device: **Lighting**, **Buttons**, **Performance** (mouse: DPI, polling).
A **Sync lighting** toggle above both cards. A **Save to device** button per card (nothing is
written until it is pressed), **Profiles** (save/load/export JSON). Clear errors when the browser
lacks WebHID, the device is unplugged or a write fails. Visual design: mockup in `D:\extra`
first, shown to the user with screenshots before building it out.

## Left to the builder

- Exact UI layout and styling, within the structure above, after the user sees a mockup.
- Report timing, retries and timeouts in `hid.js`.
- Test fixtures format.
- Whether to show a "read current settings" button or read on connect, depending on phase 1.
