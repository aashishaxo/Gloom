# Cosmic Byte Orcus (`30FA:1440`): protocol notes

Source: USB capture `captures/orcus-brightness.pcap` (2026-12-19, not in git), recorded while the
vendor app "Gaming Mouse 3.0" started. Decoded with `tools/orcus_decode.py`. Everything below
was **observed** being sent by the vendor app. Meanings marked *guess* are not yet confirmed.

## Transport

- All settings traffic is HID **feature report ID 7**, 8 bytes including the ID (7-byte
  payload), on interface 1, vendor collection `0xFF01`/`1`. This is the only feature report
  Chrome exposes (phase 0), so **WebHID can send everything the vendor app sends.**
- The app sent 867 `SET_REPORT` requests and 1 `GET_REPORT`. The mouse sends nothing back in
  response to the writes; the app does not read settings back.

## Packet layout

```
07 18 <cmd> <i> <addr lo> <addr hi> <value> <len-1>
```

| cmd | Seen as | Meaning |
|---|---|---|
| `03` | `07 18 03 i lo hi v n` | Load byte `i` (0–7) of the next chunk with value `v`; `n` = chunk length − 1 |
| `09` | `07 18 09 00 lo hi 00 n` | Write the loaded chunk (`n`+1 bytes) to address `hi:lo` |
| `00` | `07 18 00 00 lo hi 00 00` | Sent after every `09`, same address. *Guess:* end of write / wait |
| `10` | `07 18 10 00 00 00 00 00` | Sent once after all writes. *Guess:* apply / reload settings |

Chunks are at most 8 bytes and start on 8-byte boundaries, except the short writes listed below.
About 10–20 ms between requests.

## What the app does when it starts

1. `GET_REPORT` 7 → mouse answers `07 00 52 09 37 00 03 77` (meaning unknown; *guess:*
   status or firmware info).
2. Writes 1 byte `03` to `0x0001`.
3. Writes 8-byte chunks to `0x0008`–`0x006F`, then `0x0098`–`0x00FF`.
4. Writes zeros to all of `0x0100`–`0x01FF` and `0x0200`–`0x02CF` (*guess:* empty macro
   storage).
5. Writes `0x006E` (2 bytes), `0x0070` (8), `0x0078` (3), `0x007F` (1) last.
   *Guess:* a header or "settings valid" area written last so a half-finished write is ignored.
6. Sends command `10`.

**Every launch of the vendor app rewrites the mouse's whole settings memory from the app's own
saved settings.** So once ICTUS is in use, opening the Cosmic Byte app will overwrite what ICTUS
set.

## Memory written at startup (non-zero part)

```
0x0001: 03
0x0008: 21 22 23 24 25 2c 00 2b
0x0010: 00 00 00 30 08 46 cf 12
0x0018: 11 3f 32 00 f3 ff 00 00
0x0020: 00 10 ff ff 8f 00 00 ff
0x0028: 80 ff 00 bf 00 ff ff ff
0x0030: 00 00 ff 7f 00 00 00 00
0x0038: 00 00 07 00 00 00 8f 20
0x0040: 80 00 00 6e 21 22 23 24
0x0048: 25 2c 00 2b 00 00 00 00
0x0050: 21 22 23 24 25 2c 00 2b
0x0060: 21 22 23 24 25 2c 00 2b
0x006E: 00 04
0x0070: 08 04 10 04 18 04 00 71
0x0078: 00 20 04
0x007F: 00
```

Everything else written was zero. Patterns worth testing:

- `21 22 23 24 25 2c 00 2b` appears 4 times (`0x0008`, `0x0044`, `0x0050`, `0x0060`).
  *Guess:* button assignments, one copy per onboard profile.
- `0x0043` holds `6e`, which is also the address of the late 2-byte write. *Guess:* a pointer.
- Colour values: if the app turns its 0–15 colour levels into `(v << 4) | 0x0F`, the stored
  default cycle colour 0 (0, 15, 7) would be `00 ff 7f`, which appears at `0x0031`. Unconfirmed.

## Addresses observed (allow-list candidates)

`0x0001`, `0x0008`–`0x0077`, `0x0078`–`0x007A`, `0x007F`, `0x0098`–`0x02CF`. Never written:
`0x0000`, `0x0002`–`0x0007`, `0x007B`–`0x007E`, `0x0080`–`0x0097`, anything from `0x02D0` up. A
driver must not write anywhere outside the observed ranges.

## Changes observed (capture `orcus-brightness-2.pcap`, 2026-12-19)

The app re-uploads the whole memory (685 bytes, about 2.6 s) for **every** change, not just the
changed bytes. Diffing each upload against the previous one (`tools/orcus_decode.py --diff`):

| Upload (clock) | Changed bytes |
|---|---|
| 00:18:18 | `0x001C` `f3 → b3`, `0x0033` `7f → ff` |
| 00:18:22 | `0x001C` `b3 → e3`, `0x0033` `ff → 7f` |
| 00:18:34 | `0x001C` `e3 → e4` |

So lighting lives at `0x001C` (probably two 4-bit fields) and `0x0033`. Which field is
brightness, speed or effect waits on the user's note of what was changed, in what order.

## Next captures

Change one setting at a time with the app already open (so the startup upload is not in the
recording), and diff against the startup image above:
brightness, speed, effect, one colour, DPI stage, one button remap, profile switch.

## Lighting controls in the app (2026-12-20)

Learned from a session in the app with recording on: the user picked an effect and stepped
brightness and speed. Claude did the rest by sending clicks to the app's own window
(`tools/window_*.ps1`, `tools/color_dialog.ps1`), so every write still came from the app. The app's
saved settings were followed with `tools/watch_ini.py`.

**Effects**, in menu order. `LED_TYPE` in `[ShareData]` is the menu position, counted from 0. The
controls listed are the ones the Backlight tab shows for that effect:

| `LED_TYPE` | Effect | Controls |
|---|---|---|
| 0 | DPI Breathing Effect | Speed |
| 1 | Cycle Breathing Effect | 7 colours with ticks, Speed |
| 2 | Light On | Brightness |
| 3 | Flowing Water Effect | 7 colours with ticks, Brightness, Speed, Symmetry, Clockwise / Anti Clockwise / Two way / Overwrite |
| 4 | Mono Water Effect | 7 colours with ticks, Brightness, Speed, Symmetry, Clockwise / Anti Clockwise / Two way |
| 5 | Comet Streak | 7 colours with ticks, Brightness, Speed, Symmetry, Clockwise / Anti Clockwise / Two way |
| 6 | Neon | Speed |
| 7 | Ambilight | Speed, Symmetry, Clockwise / Anti Clockwise |
| 8 | Flicker | Speed |
| 9 | Star Trek | none |
| 10 | Ripple | Speed, Clockwise / Anti Clockwise |
| 11 | Enraptured | Speed |
| 12 | Button Response | none on the right; a reaction menu beside each button on the mouse picture (`LED_REACT_*`, per profile, not handled by ICTUS) |
| 13 | LED Off | none |

"Single Breath" and "Cycle Color" in the app's shared text file are not offered for the Orcus.

**Values** (all in `[ShareData]`; the app writes `config.ini` as soon as Apply is pressed):

- Brightness `LED_BRIGHT`: 0 to 6 (slider far left to far right).
- Speed `LED_CYCTIME`, with `LED_CYC_TIME` always the same: 0 to 5.
- Colours: clicking a colour box opens the standard Windows colour dialog (any RGB), not the
  10-swatch dialog in `skin_selcolor.ini`. Each channel is stored in `LED_USERn_R/G/B` as
  `15 - (v >> 4)` for a dialog value `v` of 0 to 255 (tested with 0, 9, 16, 31, 136, 255). So
  the factory colours (`configReset.ini`) are, in levels 0 to 15: yellow (15,14,0), blue
  (0,7,15), pink (15,0,7), green (0,15,4), red (15,0,0), cyan (0,15,15), purple (7,0,15),
  which is what the app shows.
- Colour ticks `CYC_7COL_EN`: bit n set = colour n+1 is used (127 = all seven).
- Symmetry `LED_FEATURE_SYMMETRY`: 0 or 1.
- Direction `LED_FEATURE_DIREC`: Clockwise 0, Anti Clockwise 1, Two way 2, Overwrite 3.

## Lighting map (2026-12-20)

From two sweeps with `tools/orcus_sweep.py` (77 app launches, every one recorded completely): one
`[ShareData]` value changed per launch, the app's upload compared with the unchanged one
(`tools/orcus_map.py`). Colours are stored inverted: `s = 15 - level`, level 0 to 15.

| Address | Bits | Holds |
|---|---|---|
| `0x1C` | 7 | always 1 |
| `0x1C` | 4–6 | effect code: `LED_TYPE` 0–7 → 0–7; 8–11 → 0–3 (with `0x33` bit 7); Button Response (12) → 1; LED Off (13) → 0 |
| `0x1C` | 0–3 | speed 0–5; Button Response: 8 + speed; LED Off: always 7 |
| `0x1D` | 0–6 | colour ticks, `CYC_7COL_EN` (bit n = colour n+1) |
| `0x1D` | 7 | always 1, meaning unknown |
| `0x20`–`0x31` | 4–7 | colours 1–6, three bytes each (R, G, B), `s` per channel |
| `0x20`–`0x31` | 0–3 | **DPI stage colours** 1–6 (`DPIn_R/G/B`, not inverted), same layout |
| `0x33` | 7 | 1 for `LED_TYPE` 8–11, else 0 |
| `0x33` | 0–6 | always `0x7F`, meaning unknown |
| `0x3A` | 6 | symmetry |
| `0x3A` | 4–5 | direction: Clockwise 0, Anti Clockwise 1, Two way 2, Overwrite 3 |
| `0x3A` | 7, 0–3 | always `0x07`, meaning unknown |
| `0x3E` | 4–7, 0–3 | colour 7 red, green (`s`) |
| `0x3F` | 4–7 | brightness 0–6 |
| `0x3F` | 0–3 | colour 7 blue (`s`) |

Effect byte examples: Neon at speed 4 = `E4`; Ripple (10) at speed 4 = `A4` with `0x33` = `FF`;
Button Response at speed 0 = `98`; LED Off = `87` at any speed.

**Clean-byte check:** polling rate moved `0x1E`, DPI stage `0x18`, DPI value `0x15`, DPI stage
on/off `0x19`; scroll speed and sensitivity moved nothing in the upload. None of these touch a
lighting byte. DPI stage 1's red moved the low nibble of `0x20`: **the DPI stage colours share
bytes `0x20`–`0x31` with the lighting colours**, and `0x1D`, `0x33` and `0x3A` hold bits that no
recording ever changed. Under the shared-byte rule (spec, 2026-12-20) this went to the user,
who chose to leave the DPI colours for now: ICTUS writes the factory DPI colours (blue, yellow,
green, purple, cyan, red; `DPI0..5` in `configReset.ini`) and the unexplained bits as recorded.

**Colour layout evidence.** The sweep moved only colour 1's red (`0x20`); the rest of the colour
layout rests on the app session recording (`captures/gui-auto.uploads.json`, 31 uploads):
- Colour 1, one channel at a time through the app's colour dialog: red at 255, 136, 31, 16 and 9,
  then green only, blue only and white gave `0x20`–`0x22` = `00 F0 FF`, `70 F0 FF`, `E0 F0 FF`,
  `E0 F0 FF`, `F0 F0 FF`, `F0 00 FF`, `F0 F0 0F`, `00 00 0F` (uploads 8–15): red, green, blue in
  that order, each stored as `15 - (v >> 4)`.
- In the app's last upload of that session every colour nibble moved: high nibbles of
  `0x20`–`0x31` = `E A 6 | D 9 5 | C 8 4 | B 7 3 | A 6 2 | 9 5 1`, and colour 7 as `0x3E` = `84`
  with `0x3F`'s low nibble `0`. Every slot has the same red-green-blue shape, and the low nibbles
  (DPI stage colours) never moved.
- The seven factory colours all differ, and each sits at the address this layout predicts.

The lighting set: `0x1C`, `0x1D`, `0x20`–`0x31`, `0x33`, `0x3A`, `0x3E`, `0x3F`.
Fixtures: `tests/fixtures/orcus-lighting.json` (70 recorded uploads, settings with colour levels
un-inverted, and every lighting byte as recorded).

## Lighting-only writes (2026-12-20)

Confirmed on the mouse with `spike/orcus-save-test.html` (Helium, Cosmic Byte app closed): a save
that sends only the lighting chunks, framed like the app's own upload (`GET_REPORT` 7, `03` to
`0x0001`, the chunks at `0x1C`, `0x20`, `0x28`, `0x30`, `0x33`, `0x3A`, `0x3E`, each followed by
`00`, then `10` and the final `00`), changes the lighting. The user saved LED Off and then Cycle
Breathing: the mouse showed each; DPI + and − and the side buttons behaved as before; the lighting
stayed after unplugging and replugging. So the mouse accepts partial and unaligned writes, and
ICTUS never needs to know the rest of the memory.

## Mouse page check (2026-12-20)

The user tried `mouse.html` on the Orcus with the Cosmic Byte app closed and reported that
everything works: the effects looked as they do when set from the app, DPI + and − and the side
buttons behaved as before, and the lighting stayed after unplugging and replugging. A PC restart
was not tried separately; unplugging cuts the mouse's power completely, so it is the harder test.

Still not observed on the mouse, so the page claims none of them: which end of the speed scale
(0–5) is faster, what colour Light On shows, whether DPI Breathing uses the DPI stage colours,
and what Symmetry, Two way and Overwrite look like. The page's preview runs at one pace whatever
the speed setting, and says the mouse's own animation may differ.
