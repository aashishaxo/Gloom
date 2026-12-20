"""Turn a lighting sweep (tools/orcus_sweep.py output) into the byte map and test fixtures.

  python -I tools/orcus_map.py captures/sweep-lighting.json [more.json ...]   # which bits each step moved
  python -I tools/orcus_map.py captures/sweep-lighting.json [more.json ...] --fixtures tests/fixtures/orcus-lighting.json

Read-only analysis; it never talks to a device.
"""
import json
import sys

# Lighting bytes and the bits of each that hold lighting (Task 3 of the mouse lighting plan;
# docs/protocol/orcus.md, "Lighting map"). Bits outside the mask hold something else.
LIGHTING = {
    0x1C: 0xFF,  # effect (bits 4-6, bit 7 always set), speed (bits 0-2), Button Response flag (bit 3)
    0x1D: 0x7F,  # colour ticks; bit 7 always set, meaning unknown
    **{a: 0xF0 for a in range(0x20, 0x32)},  # colours 1-6, high nibbles; low nibbles: DPI colours
    0x33: 0x80,  # bit 7: effects 8-11; bits 0-6 always 0x7f, meaning unknown
    0x3A: 0x70,  # symmetry (bit 6) and direction (bits 4-5); low nibble always 7, meaning unknown
    0x3E: 0xFF,  # colour 7 red and green
    0x3F: 0xFF,  # brightness (high nibble) and colour 7 blue (low nibble)
}


def settings(config):
    """Gloom lighting settings from the app's [ShareData] values (colour levels un-inverted)."""
    n = lambda k: int(config[k])
    return {
        "effect": n("LED_TYPE"),
        "brightness": n("LED_BRIGHT"),
        "speed": n("LED_CYCTIME"),
        "colours": [[15 - n(f"LED_USER{i}_{c}") for c in "RGB"] for i in range(7)],
        "colourOn": n("CYC_7COL_EN"),
        "symmetry": n("LED_FEATURE_SYMMETRY"),
        "direction": n("LED_FEATURE_DIREC"),
    }


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    files = [a for a in sys.argv[1:] if a.endswith(".json") and not a.startswith("tests")]
    usable = []
    for path in files:
        steps = json.load(open(path, encoding="utf-8"))
        usable += [s for s in steps if s["complete"]]
        print(f"{path}: {sum(s['complete'] for s in steps)} of {len(steps)} steps usable")
        base = {int(a, 16): int(v, 16) for a, v in steps[0]["image"].items()}
        for s in steps:
            img = {int(a, 16): int(v, 16) for a, v in s["image"].items()}
            moved = {a: base.get(a, 0) ^ v for a, v in img.items() if base.get(a) != v}
            outside = {a: bits for a, bits in moved.items() if bits & ~LIGHTING.get(a, 0)}
            flag = "" if s["complete"] else "  (not usable)"
            desc = ", ".join(f"0x{a:04x}:{base.get(a, 0):02x}->{img[a]:02x}" for a in sorted(moved)) or "no change"
            warn = ("  NON-LIGHTING BITS: " + ", ".join(f"0x{a:04x}&{b:02x}" for a, b in sorted(outside.items()))
                    if outside else "")
            print(f"{s['label']:>18}: {desc}{warn}{flag}")
    if "--fixtures" in sys.argv:
        out = sys.argv[sys.argv.index("--fixtures") + 1]
        fixtures = [{"note": s["label"], "settings": settings(s["config"]),
                     "bytes": {f"0x{a:04x}": s["image"][f"0x{a:04x}"] for a in sorted(LIGHTING)}}
                    for s in usable if not s["label"].startswith("clean-")]
        with open(out, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(fixtures, fh, indent=1)
            fh.write("\n")
        print(f"wrote {len(fixtures)} fixtures to {out}")


if __name__ == "__main__":
    main()
