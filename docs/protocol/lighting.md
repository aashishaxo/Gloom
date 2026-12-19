# Lighting options found in the vendor apps

Extracted 2026-12-18 by reading the installed vendor apps' files. Nothing was sent to either
device. Anything marked **unconfirmed** still needs a USB capture of the vendor app before a
driver may use it (see the safety rules in `docs/design.md`).

**Decision (2026-12-18):** ICTUS offers the same effects and controls as each vendor app, because
these effects are built into the device firmware. The tables below are the feature list for the
Lighting tab.

## Keyboard: Ant Esports MK1300 V2 (`36AE:FE9C`)

Source: the app's device file for `36ae_fe9c` (internal model name `AK107`, 6 × 21 key matrix),
English labels from the app's English language table (key in brackets), checked 2026-12-19.

| Value | App name (CN) | App's English label | Brightness | Speed | Colour | Direction |
|---|---|---|---|---|---|---|
| 0 | 关闭 | LightOff (2010) | | | | |
| 1 | 常亮 | Static (2001) | yes | | yes | |
| 2 | 呼吸 | Breath (2002) | yes | yes | yes | |
| 3 | 旋转 | Spin (2014) | yes | yes | | |
| 4 | 光谱 | ColorLoop (2015) | yes | yes | | |
| 5 | 左右流光 | Stream (2016) | yes | yes | yes | left / right |
| 6 | 绽放 | Bloom (2017) | yes | yes | | |
| 7 | 上下流光 | UDWawe (2018), an up/down wave | yes | yes | yes | up / down |
| 8 | 穿梭 | Cross (2019) | yes | yes | yes | |
| 9 | 雨滴 | Rain (2021) | yes | yes | yes | |
| 10 | 流星 | Meteor (2022) | yes | yes | | |
| 11 | 涟漪熄灭 | TrigSpread (2029), ripple on key press | yes | yes | yes | |
| 12 | 涟漪常亮 | TrigSpreadReverse (2028) | yes | yes | yes | |
| 13 | 按亮 | TrigSingle (2023), key lights when pressed | yes | yes | yes | |
| 14 | 九宫格 | Soduko (2024), 3×3 grid | yes | yes | yes | |
| 15 | 潮汐 | Tide (2026) | yes | yes | yes | |
| 16 | custom | CustomLighting (2027), a colour per key | | | palette only | |

- **Names in ICTUS:** the app's labels with the typos fixed, so its users find each effect: Off,
  Colour loop, Up-down wave and Sudoku for LightOff, ColorLoop, UDWawe and Soduko; the rest as the
  app writes them.
- **Brightness:** slider 0–4. **Speed:** slider 0–4. App default brightness 3, speed 1.
- **Breathing ignores brightness while its colour flag is on** (tested 2026-12-19): with Colour
  ticked, ICTUS sent brightness `00` and `04` in turn and the keyboard confirmed each, but the
  light did not change; Static with Colour ticked went dark at `00`. With Colour unticked,
  Breathing dims with brightness as expected (seen on the keyboard, not recorded). The vendor
  app's brightness slider sends the same `0B` packet (its handler only calls `setLightConfig`).
  Whether the colour's own V byte dims single-colour Breathing has not been checked.
- **Rain at speed 4 leaves every key dark** (seen 2026-12-19 by the user, from ICTUS and from
  the vendor app alike; speeds 0–3 work). ICTUS greys out speed 4 on Rain, and shows a Rain
  record saved at 4 as speed 3 so a Save fixes it. Not captured; the packet is the ordinary
  `0B` write with speed `04`.
- **Colour flag on effects without a colour setting** (Spin, Spectrum, Bloom, Meteor): the
  keyboard honours it and draws the effect in that one colour (Meteor seen in purple on
  2026-12-19). The vendor app never sends it for those effects; ICTUS no longer does either.
- **Colour:** full colour picker, sent as HSV with each channel scaled to 0–255. A "Color"
  checkbox sets the colour flag (byte 11) on or off; what "off" looks like on each effect
  (probably the built-in rainbow) is still to be seen on the keyboard.
- **Preset swatches** in the picker: `#F44E3B`, `#00FE2F`, `#1481FE`, `#1481FE` (listed twice in
  the app), `#080CFE`, `#FE00E9`, `#FE2408`.
- **Applied live:** the app sends the change as soon as a control is released; there is no
  separate save step in the lighting panel.

Packet layout, first read from the app code, then **confirmed by capture on 2026-12-19**
(`captures/mk1300-lighting.pcap`, not in git; the 64-byte exchanges are in
`tests/fixtures/mk1300v2-lighting.json`):

- Every command is one 64-byte **output report with no report ID** on the `0xFF00`/`2`
  collection, sent on interrupt endpoint 3 OUT: byte 0 = `0x06`, byte 1 = command, then the
  command's bytes, zero-padded to 64. The app sends one command at a time; the keyboard
  answers each with a 64-byte input report on endpoint 3 IN that starts `AA <command>`.
- **Write lighting**, command `0B` (11): `06 0B 0B 00 00 01 00 <effect> <brightness> <speed>
  <direction> <colour flag> <b12> <H> <S> <V>`, then zeros. Confirmed with the preset `#F44E3B`:
  H S V = `04 C1 F4`, exactly `floor(hue × 255 / 360)`, `floor(sat × 255)`, `floor(val × 255)`.
  The keyboard replies `AA 0B 01 00 00` followed by an echo of the 11 bytes (*guess:* `01` = OK).
- **Read lighting**, command `0A` (10): reply `AA 0A 0B 00 00` + the same 11 bytes from byte 5.
  So the page can show the keyboard's current lighting. The vendor app reads it with the same
  fixed positions (its `getLightConfig`). **Exception seen once (2026-12-19, ICTUS test):** after
  ICTUS wrote Breathing `02 00 00 00 01 00 59 FF 3D`, the read reply was
  `AA 0A 0A 00 00 01 00 02 00 00 00 FF 59 FF 3D 00`: field count `0A`, and one `FF` where the
  colour flag and colour index belong, so H S V sit one byte early. Effect, brightness, speed and
  direction were in place. ICTUS now reads the colour only from an 11-field reply and otherwise
  shows its default colour with a note. Why the keyboard does this is not known yet.
  The retest the same day gave the same 10-field layout on both reads, each after an ICTUS write
  with the colour flag on: `FF`, then the written H S V at bytes 12–14 (3 of 3 reads). A read
  after a write with the colour flag off has not been recorded yet. **So on Connect ICTUS uses
  `0A` only for the effect number, then reads that effect's record with `16`** (the read below),
  which the user saw return colours saved from ICTUS correctly (2026-12-19, not recorded).
- Byte 11 of a `0A` reply is not always the stored colour flag: at app start it read `01` for
  Spin, while the `16` read of Spin a few seconds later gave `00`.
- `<b12>`: the app's code calls it `singleColorIndex` and its own writes (`setLightConfig`)
  always send `00`; the stored settings it writes back when switching effect carry `08`. What
  the index selects is unknown. ICTUS sends `00`, as the app does.
- `<direction>`: the app's code sends `left || top ? 0 : 1`, with every arrow unpressed at
  start, so effects without a direction setting always get `1`. Stored factory settings hold
  `03`. **The keyboard ignores this byte** (tested 2026-12-19): with `0` and then `1` saved from
  ICTUS, Stream still ran left to right and Wave top to bottom. The app's arrows only ever send
  `0` or `1` (device file `36ae_fe9c.json`: Stream has left/right arrows, Wave up/down), so they
  cannot change it either. ICTUS offers no direction and always sends `1`.
- **Switch effect:** the app first reads that effect's stored settings (command `16`, 22:
  `06 16 00 00 00 01 00 <effect>`), then writes them back with the new effect. Confirmed: the
  keyboard remembers brightness, speed, direction and colour **per effect** (effect 10's speed 4
  and effect 2's brightness were still there when switched back to).
- The colour flag is `0` for effect 0. With the flag `0` the app still sends its last colour.
- **Unprompted reports** starting `AA FA` (from the code: lighting changed on the keyboard):
  none happened during the capture.
- **Other commands at app start** (read-only as far as seen, none needed for lighting yet):
  `05` device info (reply holds `9C FE`, the product ID), `08` ×9 key map reads (replies hold
  key codes, for button remapping later), `13` ×7 per-key colour reads and `0C` ×74 macro reads
  (the app's code, read 2026-12-19, names both; the 2026-12-18 guesses had them swapped). ICTUS
  sends `0A` without `05` first; if the keyboard ever ignores that, add the observed `05` before it.

### Custom lighting (effect 16, a colour per key)

From the app's code (`page-…js`, read 2026-12-19) and the 2026-12-18 start-up capture.

- **Keys are numbered by grid position:** index = row × 21 + column (device file: 6 × 21 grid,
  `key_index_max` 126, 104 keys at indices 0–124; Esc 0, F1 1, `~` 21, `1` 22). Colours are
  3 bytes each, R G B, at byte offset 3 × index.
- **Read all colours, seen in capture:** `06 13 3A <offset lo> <offset hi>`, then zeros, at
  offsets 0, 56, … 336 (7 reads, 392 bytes for the 378 needed). Reply: `AA 13 3A <offset lo>
  <offset hi> 00 00 00`, then 56 colour bytes from byte 8.
- **Set one key, seen in capture 2026-12-19** (11 writes): `06 14 03 <3 × index lo>
  <3 × index hi> 00 00 00 R G B`; reply `AA 14 01` + the same bytes from byte 3. Seen for Esc
  (`00 00`), `~` (`3F 00`), A (`C0 00`), Scroll Lock (`2A 00`), Pause (`2D 00`) and index 92
  (`14 01`). The app sends it whenever a key is clicked while Custom lighting is on, on its Key
  tab too: there the click colours the key instead of opening its remap.
- **Set many keys, from the code only:** `06 12 <n + 3> <offset lo> <offset hi> 00 00 00` + up
  to 56 colour bytes (n = 56, or what is left in the last piece). The app's code has it, but
  nothing in the app calls it, so a capture will not show it; ICTUS will not use it.
- **Switching to Custom lighting, seen in capture 2026-12-18:** the ordinary effect switch.
  `06 16 00 00 00 01 00 10` read effect 16's record (`01 00 10 04 02 03 00 08 FF FF 3C`), then
  `06 0B 0B 00 00 01 00 10 04 02 03 00 08 FF FF 3C` wrote it back.
- **Never send:** `06 0F FF` (the app's restore-factory-settings) and command `5A` with `A0`
  (`goToIAP`, the firmware-update mode). Both sit next to these commands in the app's code.
  `06 0F 04` (the app's macro reset) is the same command family: not used either.

### Key map and macros (recorded 2026-12-19; remap writes not yet seen)

- **Key map read, seen:** `06 08 3A <offset lo> <offset hi> 00 <layer>` at offsets 0–448 (9 reads
  = 504 bytes = 126 keys × 4 bytes) for layer 0 (Main) and layer 1 (Fn). Each key is 4 bytes
  (the app's `type, code1, code2, code3`), in grid order like the colours.
- **Remap writes, code only:** one key `06 10 07 <4 × index lo> <4 × index hi> 00 <layer> 00
  <type> <code1> <code2> <code3>`; all keys `06 09 3B …`. The 2026-12-19 recording has none:
  Custom lighting was on, so the clicks on the Key tab coloured keys instead.
- **Macro save, seen:** the app rewrites the whole 4096-byte macro memory: 70 pieces of
  `06 0D <n> <offset lo> <offset hi>` + n bytes (n = 59, the last 25); reply `AA 0D 01`. Reading
  of the one macro saved (*inferred*): bytes 0–1 hold its start (`40 00` = 64), unused slots
  `FF`; at 64 a 2-byte length, then 4-byte events `<kind> <HID key code> <delay lo> <delay hi>`
  (`42 04` = A down, `02 04` = A up, `42 05`/`02 05` = B; delays in ms); `82` marks the last.
- **Profile select, seen once:** `06 FB 00` (reply `AA FB 01`) when the Key tab opened, followed
  by the key map reads. The app's code: `setCurrentProfile(n)` sends `FB n`.

## Mouse: Cosmic Byte Orcus (`30FA:1440`)

Source: `skins\1_INI_EN\LanguageText.ini` (effect names), `skins\config\config.ini` and
`configReset.ini` (settings), `skins\1_INI_EN\skin_color.ini` (lighting screen controls),
`skins\color_normal.jpg` (preset swatches).

Effect names in the app's text table:

| # | App name (CN) | English name |
|---|---|---|
| 1 | DPI色呼吸 | DPI Breathing Effect |
| 2 | 循环呼吸 | Cycle Breathing Effect |
| 3 | 常亮 | Light On |
| 4 | 行云流水 | Flowing Water Effect |
| 5 | 单灯流水 | Mono Water Effect |
| 6 | 彗星扫尾 | Comet Streak |
| 7 | 霓虹 | Neon |
| 8 | 流光溢彩 | Ambilight |
| 9 | 闪烁 | Flicker |
| 10 | 星际迷航 | Star Trek |
| 11 | 水波纹 | Ripple |
| 12 | 眉飞色舞 | Enraptured |
| 13 | 按键响应 | Button Response |
| 14 | 静音 | LED Off |
| 15 | 单色呼吸 | Single Breath |
| 16 | 循环颜色 | Cycle Color |

**Unconfirmed:** this is a shared text table for several mice. Which of these the Orcus
dropdown shows, and the number each one sends to the mouse, cannot be read from the files. The
dropdown background image has 14 rows, a weak hint only. Check by opening the app's Backlight
tab, or from captures.

Lighting settings stored per onboard profile (4 profiles: Office, Game I, Game II, Game III):

| Setting | Config key | Default | Notes |
|---|---|---|---|
| Effect | `LED_TYPE` | 1 | Index meaning unconfirmed |
| Brightness | `LED_BRIGHT` | 4 | Range unconfirmed |
| Speed | `LED_CYCTIME` / `LED_CYC_TIME` | 2 | Range unconfirmed |
| Cycle colours | `LED_USER0..5_R/G/B` | see below | UI shows 7 slots with on/off ticks; config holds 6 |
| Single colour | `LED_FEATURE_SCOLOR` | 0 | |
| Direction | `LED_FEATURE_DIREC` | 0 | UI: Clockwise, Anti Clockwise, Two way, Overwrite |
| Symmetry | `LED_FEATURE_SYMMETRY` | 0 | |
| LED-switch button cycle | `LED_TYPE_SW_EN0..9` | all 0 | Which effects the LED button steps through |
| Per-button reaction | `LED_REACT_EN0..11`, `LED_REACT_TYPE0..11` | on, type 0 | "Button Response" lighting |
| DPI stage colours | `DPI0..5_R/G/B` | see below | Each DPI stage has its own colour |

**Colours are stored as 0–15 per channel** (4 bits) in the app's config. Whether the mouse
itself takes 4-bit values is unconfirmed. If it does, it can show 4,096 colours, and a "sync"
with the keyboard has to round the keyboard's colour to the nearest one.

Default cycle colours (0–15 per channel, with the nearest 8-bit colour):

| Slot | R, G, B | Approx. |
|---|---|---|
| 0 | 0, 15, 7 | `#00FF77` |
| 1 | 11, 15, 7 | `#BBFF77` |
| 2 | 15, 7, 7 | `#FF7777` |
| 3 | 11, 15, 11 | `#BBFFBB` |
| 4 | 0, 0, 0 | off |
| 5 | 0, 0, 0 | off |

Default DPI stage colours present in the config: stage 2 = ?, 7, 7 (red value missing from the
file); stage 3 = 7, 7, 0; stage 4 = 0, 15, 15; stage 5 = 0, 0, 0. Stages 0–1 are not in the
file, so their defaults live in the program.

Preset swatches in the colour picker (sampled from the JPEG, so ±1 per channel): `#FE0000`,
`#FF017E`, `#7E01FF`, `#012AFF`, `#017EFF`, `#00FFF1`, `#01FFA9`, `#29FF01`, `#FFE401`,
`#FF5500`.

## Effects both devices have (candidates for "sync lighting")

| Look | Keyboard | Mouse |
|---|---|---|
| Off | 0 Light Off | LED Off |
| One steady colour | 1 Static | Light On |
| One colour breathing | 2 Breath | Single Breath |
| Rainbow cycling | 4 ColorLoop | Cycle Color / Cycle Breathing |

Only these four line up. Everything else is unique to one device. The mouse rows depend on the
dropdown check above.
