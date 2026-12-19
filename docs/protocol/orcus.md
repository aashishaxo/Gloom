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
