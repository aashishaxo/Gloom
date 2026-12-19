"""Decode Cosmic Byte Orcus feature-report traffic from a USBPcap capture.

Reads the SET_REPORT / GET_REPORT payloads (report ID 7, 8 bytes) that tshark extracts, groups
them by command byte and rebuilds the memory image the vendor app wrote. Read-only analysis of
a capture file; it never talks to a device.

Usage: python -I tools/orcus_decode.py captures/orcus-brightness.pcap [--dump image.txt]
"""
import collections
import subprocess
import sys

TSHARK = r"C:\Program Files\Wireshark\tshark.exe"


def reports(pcap):
    """Yield (frame, time, kind, bytes) for every report-7 transfer, in capture order."""
    out = subprocess.run(
        [TSHARK, "-r", pcap, "-Y", "usbhid.setup.bRequest || usb.data_fragment",
         "-T", "fields", "-e", "frame.number", "-e", "frame.time_relative",
         "-e", "usbhid.setup.bRequest", "-e", "usb.data_fragment"],
        capture_output=True, text=True, check=True).stdout
    for line in out.splitlines():
        frame, t, req, data = (line.split("\t") + ["", "", "", ""])[:4]
        if not data:
            continue
        kind = {"0x09": "SET", "0x01": "GET?"}.get(req, "REPLY")
        yield int(frame), float(t), kind, bytes.fromhex(data)


def uploads(pcap):
    """Split a capture into uploads (ending with command 0x10); return [(start_time, {addr: value})].

    Write layout: 07 18 03 <i> <addr lo> <addr hi> <value> <len-1>, then 07 18 09 ... commits.
    """
    result, image, chunk, start = [], {}, [], None
    for frame, t, kind, b in reports(pcap):
        if kind != "SET":
            continue
        start = t if start is None else start
        cmd = b[2]
        if cmd == 0x03:
            chunk.append(b)
        elif cmd == 0x09:
            base = b[5] << 8 | b[4]
            for x in chunk:
                image[base + x[3]] = x[6]
            chunk = []
        elif cmd == 0x10:
            result.append((start, image))
            image, start = {}, None
    if image:
        result.append((start, image))  # unfinished upload at the end of the capture
    return result


def diff(a, b):
    """Addresses whose value differs between two images (missing counts as a difference)."""
    return {k: (a.get(k), b.get(k)) for k in sorted(set(a) | set(b)) if a.get(k) != b.get(k)}


def main():
    if "--diff" in sys.argv:
        # Usage: orcus_decode.py --diff baseline.pcap changes.pcap
        sys.stdout.reconfigure(encoding="utf-8")
        base_pcap, pcap = sys.argv[2], sys.argv[3]
        prev_t, prev = uploads(base_pcap)[-1]
        print(f"baseline: last upload in {base_pcap} ({len(prev)} bytes)")
        for t, img in uploads(pcap):
            changes = diff(prev, img)
            print(f"\nupload at t={t:.1f}s: {len(img)} bytes, {len(changes)} changed vs previous")
            for addr, (old, new) in changes.items():
                fmt = lambda v: "--" if v is None else f"{v:02x}"
                print(f"  0x{addr:04x}: {fmt(old)} -> {fmt(new)}")
            prev = img
        return

    sys.stdout.reconfigure(encoding="utf-8")
    pcap = sys.argv[1]
    rows = list(reports(pcap))
    sets = [r for r in rows if r[2] == "SET"]
    print(f"{len(rows)} report payloads, {len(sets)} SET_REPORT")
    print("byte 1 values:", collections.Counter(r[3][1] for r in sets))
    print("command (byte 2):", collections.Counter(r[3][2] for r in sets))
    print("byte 7 values:", collections.Counter(r[3][7] for r in sets))
    for r in rows:
        if r[2] != "SET":
            print(f"non-SET frame {r[0]} t={r[1]:.3f}: {r[2]} {r[3].hex(' ')}")

    # Assumed layout of a write: 07 18 03 <offset> <block> 00 <value> <b7>
    image = {}
    order = []
    for frame, t, kind, b in sets:
        cmd, off, block, val, b7 = b[2], b[3], b[4], b[6], b[7]
        if cmd == 0x03:
            addr = (block, off)
            image[addr] = (val, b7)
            order.append(addr)
        elif cmd not in (0x09, 0x00):
            print(f"other command frame {frame}: {b.hex(' ')}")

    blocks = sorted({a[0] for a in image})
    print(f"\n{len(image)} bytes written in {len(blocks)} blocks; blocks: "
          + " ".join(f"{x:02x}" for x in blocks))
    lines = []
    for blk in blocks:
        vals = [image.get((blk, i)) for i in range(8)]
        data = " ".join(f"{v[0]:02x}" if v else "--" for v in vals)
        tail = " ".join(f"{v[1]:02x}" if v else "--" for v in vals)
        lines.append(f"block {blk:02x}: {data}   | byte7: {tail}")
    print("\n".join(lines))
    if "--dump" in sys.argv:
        with open(sys.argv[sys.argv.index("--dump") + 1], "w", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
