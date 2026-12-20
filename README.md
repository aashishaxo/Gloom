# ICTUS

One web page to set the lighting, buttons and DPI of a keyboard and a mouse from two different
brands, without installing either vendor's software.

> **Status: keyboard and mouse lighting work.** The design is in
> [docs/design.md](docs/design.md).

## Start here

**Open it live: <https://aashishaxo.github.io/ICTUS/>** in Chrome or Edge. It opens on the
keyboard; use the **Mouse** link at the top to switch to the
[mouse page](https://aashishaxo.github.io/ICTUS/mouse.html).

To run it from your own copy instead, download or clone the repo and open
[`index.html`](index.html) in Chrome or Edge.

## Why

Every peripheral brand ships its own Windows app for RGB and button settings. Two devices from
two companies means two apps, often running in the background. ICTUS replaces them with a
single page you open, use and close.

## Supported devices

| Device | Type | USB ID | Status |
|---|---|---|---|
| Ant Esports MK1300 V2 | Keyboard (wired) | `36AE:FE9C` | Lighting (effects and per-key colours) |
| Cosmic Byte Orcus (825 sensor) | Mouse (wired) | `30FA:1440` | Lighting (built-in effects) |

Neither device is supported by [OpenRGB](https://openrgb.org), and neither vendor publishes its
USB protocol, so both are being worked out here.

## How it works

- ICTUS is a local HTML file: open `index.html` (keyboard) or `mouse.html` (mouse) from disk in
  a desktop Chromium browser (Chrome, Edge or similar). There is nothing to host or install.
- The page uses [WebHID](https://developer.chrome.com/docs/capabilities/hid), which Firefox
  and Safari do not support.
- You connect each device with the browser's own device picker, change settings, and press
  **Save to keyboard** or **Save to mouse**. Each page shows a drawing of its device with the
  chosen lighting before anything is saved.
- Settings are written to the device's own memory, so they stay after the page is closed and
  after a restart (checked for the keyboard's lighting on 2026-12-19; the mouse's lighting stays
  after unplugging, checked on 2026-12-20).
- The mouse can't report its lighting, so the mouse page shows what ICTUS saved last (kept in the
  browser) or the factory lighting. ICTUS writes only the lighting part of the mouse's memory:
  DPI levels, buttons and macros stay as the Cosmic Byte app left them. The DPI stage colours
  share bytes with the lighting, so every save puts them back to the factory colours. Close that
  app while using ICTUS: it rewrites the whole mouse when it starts.
- Nothing is installed and nothing runs in the background.

## Planned features

- A sync toggle that sets both devices to the same look.
- Mouse DPI stages, polling rate and button remapping: undecided (2026-12-20). Macros are out
  for both devices.
- Profiles saved to and loaded from JSON files.

Only settings the devices store themselves are in scope. Per-game automatic profile switching
and animations synced across both devices need a background app, so they are out of scope.

## Safety

Sending the wrong bytes to a keyboard or mouse can leave it misbehaving, so the drivers:

- only send commands that were observed from the vendor's own software,
- keep values inside the ranges the vendor software allows,
- never send firmware-update or bootloader commands,
- never allow left click to be remapped.

Use it at your own risk. Keep the vendor software around until you have checked that ICTUS
works with your device.

## Disclaimer

ICTUS is an independent project. It is not affiliated with, endorsed by or supported by Ant
Esports or Cosmic Byte. Product names belong to their owners. This repository contains no vendor
code, firmware or software. Device protocols are worked out by studying how the vendor software
talks to the devices, for interoperability, and every driver here is written from scratch.
