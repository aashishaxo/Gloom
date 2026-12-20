# Mouse lighting for the Cosmic Byte Orcus: design

Date: 2026-12-20. Status: draft, waiting for the user's approval. Builder check done; the
user's answers are in (per-button lighting left alone, colour choice, shared-byte rule).

## Intent

The user wants to stop depending on the Cosmic Byte app ("Gaming Mouse 3.0"). For now ICTUS takes
over the mouse's **lighting only**: the user's words were "just copy the rgb effects that are given
in the factory app and that's it for now". The user picks an effect on the ICTUS page, saves it to
the mouse and closes the page; the mouse keeps it with nothing running.

## Goals

- A Mouse page in ICTUS, reached from the device switcher that now shows "Mouse: Not supported
  yet".
- Exactly the lighting effects the Cosmic Byte app offers for the Orcus, under the app's names,
  in the app's order. For each effect, exactly the controls the app shows for it, with the same
  ranges and steps. From the app's lighting tab layout (`skins\1_INI_EN\skin_color.ini`) the
  possible controls are: brightness slider, speed slider, 7 cycle colours each with an on/off
  tick, Symmetry, and a direction choice (Clockwise, Anti-clockwise, Two way, Overwrite).
  The per-button lighting settings on the same tab are left out (see Non-goals).
- **Colours (decided 2026-12-20):** the app's 10 swatches as presets, plus a custom picker
  limited to the levels the mouse stores (16 per channel, 0 to 15, as in the app's settings
  file). The picker is there so the factory colours, which are not among the swatches, can
  always be set again. The swatches come first and look like the app's.
- **Save** writes only the lighting part of the mouse's memory (approach A below). DPI, buttons
  and everything else on the mouse stay as the Cosmic Byte app last left them.
- The lighting survives closing the page, unplugging the mouse and restarting the PC, with the
  Cosmic Byte app closed.

## Non-goals

- DPI stages, polling rate, buttons, sensitivity, scroll speed and double-click speed. The user
  will decide on these later (2026-12-20); nothing here should make adding them harder.
- Macros: dropped for good (user, 2026-12-20).
- The mouse's 4 onboard profiles (Office, Game I, Game II, Media).
- **Per-button lighting (decided 2026-12-20).** The app's Backlight tab shows a tick and a
  dropdown beside each button for some effects (`K1..K9_REACT_EN`/`_TYPE` in `skin_color.ini`;
  drawn in `skins\led_normal.jpg`). The app stores them per profile (`LED_REACT_EN0..11`,
  `LED_REACT_TYPE0..11` under `[Config0]`–`[Config3]`), probably beside the button assignments.
  ICTUS offers every effect, Button Response included, but never writes these settings: the
  mouse keeps whatever the app last saved. This keeps lighting saves away from button bytes.
- Sync lighting with the keyboard.
- Editing the DPI stage colours. The "DPI Breathing" effect (if the app offers it for this mouse)
  shows them; ICTUS leaves them as they are. They belong to the DPI feature, if it comes.

## Anti-goals (a failure even if it works)

- A lighting save that changes anything other than lighting: DPI, buttons, polling rate.
- Sending a command, address or value the Cosmic Byte app was not seen sending. The lighting
  writes go only to bytes the app itself writes for lighting.
- Anything that must keep running for the lighting to hold.

## Constraints and known facts

From `docs/protocol/orcus.md` and the app's files (`C:\Program Files (x86)\Cosmic Byte`):

- All settings go through HID feature report 7 (8 bytes with the ID) on the vendor collection
  `0xFF01`/`1` of `30FA:1440`, interface 1. Chrome exposes it (phase 0). Packet:
  `07 18 <cmd> <i> <addr lo> <addr hi> <value> <len-1>`. Commands seen: `03` load one byte of
  a chunk, `09` write the loaded chunk to an address, `00` after each write, `10` once at the end.
- The app writes chunks of 1 to 8 bytes. Most start on 8-byte boundaries, but it also writes
  1-, 2- and 3-byte chunks at `0x0001`, `0x006E`, `0x0078`, `0x007F`.
- **The mouse can't be read.** The app sends one `GET_REPORT` at startup (answer
  `07 00 52 09 37 00 03 77`, meaning unknown) and never reads settings back. So ICTUS can't show
  what lighting is on the mouse now.
- The app rewrites the mouse's whole settings memory (685 bytes, about 2.6 s) at every launch and
  every change. **Opening the Cosmic Byte app later replaces ICTUS's lighting with the app's own
  saved lighting.**
- Lighting bytes seen changing so far: `0x001C` and `0x0033`. The rest is unmapped. `0x001C`
  went `f3 → b3 → e3 → e4` while the saved effect went 7 → 6 and speed 3 → 4: the low nibble
  looks like speed; the top bits are not yet explained.
- **Shared-byte rule (decided 2026-12-20).** If any byte that holds lighting also holds part of a
  non-lighting setting, or bits no lighting control changes, work stops and the user decides.
  The mouse can't be read, so ICTUS can't keep bits it does not know, and a guess could silently
  change DPI, polling rate or buttons.
  **Applied 2026-12-20:** the DPI stage colours share bytes `0x20`–`0x31` with lighting colours
  1–6, and `0x1D`, `0x33`, `0x3A` hold bits no recording ever changed (`docs/protocol/orcus.md`,
  "Lighting map"). The user chose to leave the DPI colours alone for now: ICTUS writes them as
  the factory colours (the user's current ones) and the unexplained bits as recorded, and shows
  no DPI colour controls.
- The app's colour picker is a dialog of 10 fixed swatches (red, pink, purple, blue, sky blue,
  cyan, teal, green, yellow, orange) with OK and Cancel (`skin_selcolor.ini`,
  `skins\color_normal.jpg`). The factory cycle colours in `[ShareData]`, such as (15,0,11) and
  (15,8,0), are not among them. The free "User color" controls in `skin_color.ini` are
  commented out.
- The mouse lights up through the honeycomb holes around the logo at the back (the app's
  picture, `skins\led_normal.jpg`). That is what the preview draws.
- The app runs without elevation (`asInvoker`) and does not start with Windows, so launches for
  the sweeps need no UAC click, and a reboot does not overwrite ICTUS's lighting.
- The app keeps its settings in `skins\config\config.ini` (Everyone has full control, so it can be
  edited without admin); `configReset.ini` is the factory copy. Lighting lives in `[ShareData]`:
  `LED_TYPE`, `LED_BRIGHT`, `LED_CYCTIME`/`LED_CYC_TIME`, `LED_USER0..6_R/G/B` (0 to 15),
  `LED_TYPE_SW_EN0..9`, `LED_FEATURE_SCOLOR/SYMMETRY/DIREC`, `LED_USER_COLOR`. The user's file
  differs from factory only in `LED_TYPE` (7 to 6) and speed (3 to 4), which matches the
  2026-12-19 recording where `0x001C` and `0x0033` changed.
- The app's text file names 16 lighting effects (DPI Breathing, Cycle Breathing, Light On, Flowing
  Water, Mono Water, Comet Streak, Neon, Ambilight, Flicker, Star Trek, Ripple, Enraptured, Button
  Response, LED Off, Single Breath, Cycle Color), but that file is shared across Cosmic Byte mice;
  `LED_TYPE_SW_EN0..9` hints that the Orcus has 10. The real list is whatever the app's effect
  menu shows for this mouse.
- Existing code: `src/hid.js` checks every report against a driver allow-list (`prefix`, `zeroAt`,
  `zeroFrom`), which can't yet express "only these addresses". `src/app.js` and `index.html` are
  the keyboard page.

## Approaches (how Save writes)

1. **A. Write only the lighting bytes (chosen by the user, 2026-12-20).** Send only the
   memory bytes that hold lighting, using the app's own commands (`03`, `09`, `00`, then `10`),
   in chunks that cover lighting bytes and nothing else, so no neighbouring byte is ever
   rewritten. DPI and buttons stay as the app left them, and ICTUS never needs to know them.
   Risk: the app never does a partial write; the mouse may ignore one, or need the late
   `0x006E`–`0x007F` writes to accept it. One test settles it.
2. **B. Rewrite the whole memory, like the app (fallback).** ICTUS keeps a recorded copy of the
   mouse's full memory, changes the lighting bytes and writes all of it. Proven to work. But the
   copy is frozen: if DPI or buttons change later, an ICTUS save quietly puts the old ones back;
   each save takes about 3 s. Used only if the test shows A does not work, and then only after
   telling the user.
3. **C. Rebuild the whole memory from scratch.** Rejected: needs the DPI and button research the
   user has not asked for.

## How it gets built

### Step 1: work out the lighting bytes

- **Effect list, controls and swatches.** The user opens the app's Backlight tab and picks each
  effect in menu order while a capture records, taking one screenshot of each effect's controls.
  Then, on one effect, they set the first cycle colour to each of the 10 swatches in turn. This
  gives the names, the order, which controls each effect shows, the bytes each effect changes,
  and the stored value of each swatch. This is the one step that needs the user's hands (vendor
  app GUI).
- **Value sweeps, done by Claude.** Back up `config.ini`, then for one setting at a time
  (each effect number, each brightness and speed step, each colour channel, symmetry,
  direction, colour ticks): edit the value in `[ShareData]`, start the app with a capture
  running, close it, and diff the upload against the previous one with
  `tools/orcus_decode.py --diff`. Only values the app's own controls can produce are used. At
  the end restore `config.ini` and start the app once, so the mouse is back to the user's
  lighting. First check, on one value, that the app really uploads from this file at launch;
  if it does not, the user does the sweeps in the app's GUI instead.
- **Clean-byte check.** Also change each non-lighting `[ShareData]` value once (`USB_SPEED`,
  `WHEEL_SPEED`, `DPI_SPEED`, `DPI_LEVEL`, one DPI stage and one DPI colour) and confirm none of
  the lighting bytes move. Any overlap triggers the shared-byte rule.
- Write the map to `docs/protocol/orcus.md`: which address and bits hold each lighting setting,
  and the value each control step produces.

### Step 2: test approach A

From a throwaway test page, send only the lighting chunks plus `00` after each and `10` at the
end, to set an effect different from the current one. The user checks: the lighting changed;
DPI button and side buttons still behave as before; the lighting is still there after unplugging
and replugging with the app closed. If any check fails, stop and come back to the user before
switching to B.

### Step 3: driver `src/drivers/cosmicbyte-orcus.js`

Same shape as `ant-mk1300v2.js`: `match` (`30FA:1440`, usage page `0xFF01`, usage `1`),
`effects` (name, value, which controls, ranges), `defaults`, `rules` for `hid.js`, pure encode
functions (lighting settings to the list of feature reports) unit-tested with `node --test`
against bytes from the recordings, and `apply(link, settings)`. The allow-list admits only
report 7, length 7 payload, prefix `18`, commands `03`/`09`/`00`/`10`, and addresses inside the
lighting set from step 1. Writes are paced like the app's (about 10 to 20 ms apart) and expect
no reply.

### Step 4: the Mouse page

- *(My call)* A separate `mouse.html` sharing `src/style.css`, `src/hid.js` and the fonts, so
  the keyboard page and `app.js` stay untouched. The device switcher on both pages links between
  them.
- Layout follows the keyboard page: Connect, a preview of the mouse lit with the chosen effect
  (ICTUS's approximation, labelled as such), the effect list, that effect's controls, the bytes
  Save will send, and Save. For Button Response, a line saying the per-button settings stay as
  the Cosmic Byte app saved them.
- *(My call)* Because the mouse can't be read, the page shows the lighting ICTUS last saved to
  the mouse (kept in the browser's `localStorage`); the first time, the app's factory lighting
  from `configReset.ini`, with a line saying ICTUS can't read the mouse.
- A short note that opening the Cosmic Byte app replaces ICTUS's lighting.
- Mockup in `D:\extra` first, matching the keyboard page, with screenshots shown to the user
  before it is built.

### Step 5: check on the mouse

Each effect saved from ICTUS looks as it does when set from the app; DPI and buttons unaffected;
lighting survives unplugging and a restart with the app closed. Record the result in
`docs/protocol/orcus.md` and the mouse scope in `docs/design.md`; update the README's device table.

## Calls Claude made (the user can overrule)

- Separate `mouse.html` rather than a second view inside `index.html`.
- Page starts from the lighting ICTUS last saved (or the factory lighting the first time).
- Research mostly by editing the app's `config.ini`, with a clean-byte check on the neighbouring
  non-lighting settings.
- A failed approach-A test stops work for the user's decision before falling back to B.

## Left to the builder

- How `hid.js` rules express allowed addresses.
- Write timing and how a failed or interrupted save is reported.
- The preview's drawing and animation detail, within the mockup the user approves.
- Test fixture format.
