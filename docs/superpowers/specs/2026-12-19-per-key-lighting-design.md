# Per-key lighting for the MK1300 V2: design

Date: 2026-12-19. Status: approved by the user in conversation (short design).

## Intent

The keyboard part of ICTUS is lighting only: the 16 built-in effects (done, in `main`) and per-key
colours, the vendor app's "CustomLighting" (effect 16). The user sets a fixed look (some keys in
their own colours), saves it to the keyboard and closes ICTUS. Key binds and macros are out of
scope for the keyboard (user, 2026-12-19).

## Goals

- A 17th effect button, **Custom lighting**, on the existing page.
- Picking it reads every key's colour from the keyboard and shows them on the drawing.
- The colour panel is the brush: the 6 preset swatches, the custom picker, and **Off** (black).
- Paint by clicking a key on the drawing, or clicking and dragging across keys; **Fill all keys**
  paints the whole board. Keyboard use: Tab into the drawing, arrow keys move between keys, Space
  paints the key in focus.
- **Save** switches the keyboard to Custom lighting if it is not on it, then sends one write per
  changed key. The status counts them ("Saved 12 keys. The keyboard confirmed each."). The bytes
  strip shows the first key's packet and "+ N more".
- **Discard** brings back the colours that were read.
- Brightness and speed are greyed out for Custom lighting (the vendor app offers neither).

## Non-goals

Gradients, per-key animation, saving colour schemes to files, key binds, macros, the Fn layer.

## Constraints

- Only commands seen in recordings of the vendor app (docs/protocol/lighting.md, "Custom
  lighting"): read `06 13 3A <offset>` ×7; set one key `06 14 03 <3 × index> 00 00 00 R G B`
  (reply `AA 14 01` + echo); switch with `16` then `0B` carrying effect 16. The bulk write `12`
  was never seen and is not used. `06 0F …` and `5A` are never sent.
- `hid.js` allow-list admits these packet shapes and nothing else.
- Nothing is written until Save (reads are fine).
- Keys are numbered by grid position, index = row × 21 + column (vendor device file); ICTUS's
  drawing has the same 104 keys, so each drawn key maps to one index.
- **Open check before relying on it:** whether per-key colours survive unplugging. If they do not,
  the feature cannot do what it is for (nothing runs in the background) and work stops.

## Approaches

1. **Hold edits, send only changed keys on Save, one `14` each** (chosen). Keeps ICTUS's
   nothing-until-Save rule and uses only commands seen on the wire. A full repaint is 104 short
   writes, well under a second at the speeds seen (about 2 ms per exchange).
2. Write each key the moment it is clicked, as the vendor app does. Rejected: breaks the Save
   rule, and a drag would send dozens of writes the user never confirmed.
3. Use the bulk write `12` (56 bytes per packet). Rejected: never seen in a recording, so the
   safety rules forbid it.

## Decided

- Effect name "Custom lighting" (the app's "CustomLighting", spaced, in line with the other names).
- Save order follows the vendor app: the effect switch (`0B` with 16) first when needed, then the
  key writes.
- The effect record written for the switch is effect 16's own record as read with `16`, with only
  the effect byte set, as the vendor app does.

## Left to the builder

The mapping table from drawn keys to grid indices (derived from the device file and pinned by a
test), how the allow-list expresses the new shapes, what happens when a save fails part-way (it
must say how many keys were saved), and how the drawing shows a key under keyboard focus.
