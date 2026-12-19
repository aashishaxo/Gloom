# Lighting options found in the vendor apps

Extracted 2026-12-18 by reading the installed vendor apps' files. Nothing was sent to either
device. Anything marked **unconfirmed** still needs a USB capture of the vendor app before a
driver may use it (see the safety rules in `docs/design.md`).

**Decision (2026-12-18):** ICTUS offers the same effects and controls as each vendor app, because
these effects are built into the device firmware. The tables below are the feature list for the
Lighting tab.

## Keyboard: Ant Esports MK1300 V2 (`36AE:FE9C`)

Source: the app's device file for `36ae_fe9c` (internal model name `AK107`, 6 × 21 key matrix),
English names from the app's English language table.

| Value | App name (CN) | English name | Brightness | Speed | Colour | Direction |
|---|---|---|---|---|---|---|
| 0 | 关闭 | Light Off | | | | |
| 1 | 常亮 | Static | yes | | yes | |
| 2 | 呼吸 | Breath | yes | yes | yes | |
| 3 | 旋转 | Spin | yes | yes | | |
| 4 | 光谱 | ColorLoop (spectrum) | yes | yes | | |
| 5 | 左右流光 | Stream (left/right) | yes | yes | yes | left / right |
| 6 | 绽放 | Bloom | yes | yes | | |
| 7 | 上下流光 | Up/down wave | yes | yes | yes | up / down |
| 8 | 穿梭 | Cross | yes | yes | yes | |
| 9 | 雨滴 | Rain | yes | yes | yes | |
| 10 | 流星 | Meteor | yes | yes | | |
| 11 | 涟漪熄灭 | TrigSpread (ripple on keypress) | yes | yes | yes | |
| 12 | 涟漪常亮 | TrigSpreadReverse | yes | yes | yes | |
| 13 | 按亮 | TrigSingle (key lights when pressed) | yes | yes | yes | |
| 14 | 九宫格 | Sudoku (3×3 grid) | yes | yes | yes | |
| 15 | 潮汐 | Tide | yes | yes | yes | |
| 16 | custom | Custom lighting (per key) | | | palette only | |

- **Brightness:** slider 0–4. **Speed:** slider 0–4. App default brightness 3, speed 1.
- **Colour:** full colour picker, sent as HSV with each channel scaled to 0–255. A "Color"
  checkbox switches the chosen colour on or off (probably off = the effect's built-in rainbow;
  **unconfirmed**).
- **Preset swatches** in the picker: `#F44E3B`, `#00FE2F`, `#1481FE`, `#1481FE` (listed twice in
  the app), `#080CFE`, `#FE00E9`, `#FE2408`.
- **Applied live:** the app sends the change as soon as a control is released; there is no
  separate save step in the lighting panel.

Packet layout as read from the app code (**unconfirmed** until captured):

- Every command is one 64-byte **output report with no report ID** on the `0xFF00`/`2`
  collection (matches what phase 0 saw): byte 0 = `0x06`, byte 1 = command, then the
  command's bytes, zero-padded to 64. The app sends one command at a time and waits for the
  keyboard's 64-byte input report in reply; for lighting, the data starts at reply byte 5.
- Example, what the capture of a lighting change should show:
  `06 0B 0B 00 00 01 00 <effect> <brightness> <speed> <direction> <colour flag> 00 <H> <S> <V>`
  then zeros.
- The keyboard also sends an unprompted input report starting `AA FA` that the app treats as a
  lighting update (probably when lighting is changed with Fn keys). So the page can follow
  changes made on the keyboard itself.
- Read current lighting: command `10`. The device answers, so the page can show current
  settings.
- Write lighting: command `11` with 11 bytes: type (1), 0, effect, brightness, speed, direction,
  colour flag, 0, H, S, V. The colour flag is forced to 0 for effect 0.
- Switch effect: the app first asks the device for that effect's stored settings (command `22`),
  then writes them back with the new effect. So the keyboard appears to remember brightness,
  speed and colour **per effect**.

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
