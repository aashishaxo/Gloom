# ICTUS

One web page to set the lighting, buttons and DPI of a keyboard and a mouse from two different
brands, without installing either vendor's software.

> **Status: keyboard lighting works. Mouse in progress.** The design is in
> [docs/design.md](docs/design.md).

## Why

Every peripheral brand ships its own Windows app for RGB and button settings. Two devices from
two companies means two apps, often running in the background. ICTUS replaces them with a
single page you open, use and close.

## Supported devices

| Device | Type | USB ID | Status |
|---|---|---|---|
| Ant Esports MK1300 V2 | Keyboard (wired) | `36AE:FE9C` | Lighting (effects and per-key colours) |
| Cosmic Byte Orcus (825 sensor) | Mouse (wired) | `30FA:1440` | Protocol research |

Neither device is supported by [OpenRGB](https://openrgb.org), and neither vendor publishes its
USB protocol, so both are being worked out here.

## How it works

- ICTUS is a local HTML file: open `index.html` from disk in a desktop Chromium browser
  (Chrome, Edge or similar). There is nothing to host or install.
- The page uses [WebHID](https://developer.chrome.com/docs/capabilities/hid), which Firefox
  and Safari do not support.
- You connect each device with the browser's own device picker, change settings, and press
  **Save to keyboard**. The page shows a drawing of the keyboard with the chosen lighting
  before anything is saved.
- Settings are written to the device's own memory, so they stay after the page is closed and
  after a restart (checked for the keyboard's lighting on 2026-12-19).
- Nothing is installed and nothing runs in the background.

## Planned features

- Lighting: effect, colour, brightness and speed per device, plus a sync toggle that sets both
  devices to the same look.
- Mouse performance: DPI stages and polling rate.
- Button remapping and macros for the mouse, where it stores them onboard. The keyboard stays
  lighting only.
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
