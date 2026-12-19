"""Decode MK1300 V2 keyboard traffic from a USBPcap capture.

Keeps only 64-byte payloads (the vendor settings interface). Keystroke reports are 8 bytes or so
and are dropped, so nothing typed during a recording reaches the output or a fixture.
Host-to-device packets starting 0x06 are commands; each is paired with the next 64-byte
device-to-host report that is not an unprompted "AA FA" lighting notice.
Read-only analysis of a capture file; it never talks to a device.

Usage: python -I tools/mk1300_decode.py captures/mk1300-lighting.pcap [--fixture out.json [--commands 0a,0b,16]]
--commands: the command numbers (byte 1, hex) the fixture keeps; default 0a,0b,16.
"""
import collections
import json
import subprocess
import sys

TSHARK = r"C:\Program Files\Wireshark\tshark.exe"
FIXTURE_COMMANDS = "0a,0b,16"


def payloads(pcap):
    """Yield (time, direction, endpoint, data) for every 64-byte payload. direction: 'out' or 'in'."""
    out = subprocess.run(
        [TSHARK, "-r", pcap, "-T", "fields",
         "-e", "frame.time_relative", "-e", "usb.endpoint_address.direction",
         "-e", "usb.endpoint_address.number", "-e", "usb.capdata", "-e", "usb.data_fragment",
         "-e", "usbhid.data"],
        capture_output=True, text=True, check=True).stdout
    for line in out.splitlines():
        # Interrupt-transfer payloads land in usbhid.data once Wireshark's HID dissector claims them.
        t, direction, endpoint, capdata, fragment, hiddata = (line.split("\t") + [""] * 6)[:6]
        raw = (capdata or fragment or hiddata).replace(":", "")
        if len(raw) != 128:
            continue
        yield float(t), "in" if direction == "1" else "out", endpoint, bytes.fromhex(raw)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    pcap = sys.argv[1]
    items = list(payloads(pcap))
    endpoints = collections.Counter((d, e) for _, d, e, _ in items)
    print("64-byte payloads per (direction, endpoint):", dict(endpoints))

    exchanges, pending, notices = [], None, 0
    for t, direction, _, data in items:
        if direction == "out" and data[0] == 0x06:
            if pending:
                exchanges.append(pending)
            pending = {"t": round(t, 3), "sent": data.hex(), "reply": None}
        elif direction == "in":
            if data[0] == 0xAA and data[1] == 0xFA:
                notices += 1
                print(f"t={t:8.3f}  notice  {data[:16].hex(' ')}")
            elif pending and pending["reply"] is None:
                pending["reply"] = data.hex()
                exchanges.append(pending)
                pending = None
    if pending:
        exchanges.append(pending)

    print(f"\n{len(exchanges)} commands, {notices} AA FA notices")
    print("commands (byte 1):", dict(collections.Counter(f"{bytes.fromhex(x['sent'])[1]:02x}" for x in exchanges)))
    for x in exchanges:
        sent = bytes.fromhex(x["sent"])
        reply = bytes.fromhex(x["reply"]) if x["reply"] else b""
        print(f"t={x['t']:8.3f}  sent  {sent[:16].hex(' ')}"
              + (f"\n            reply {reply[:16].hex(' ')}" if reply else "\n            reply (none)"))

    if "--fixture" in sys.argv:
        path = sys.argv[sys.argv.index("--fixture") + 1]
        listed = sys.argv[sys.argv.index("--commands") + 1] if "--commands" in sys.argv else FIXTURE_COMMANDS
        commands = {int(c, 16) for c in listed.split(",")}
        keep = [dict(x, note="", expect=None) for x in exchanges if bytes.fromhex(x["sent"])[1] in commands]
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(keep, fh, indent=1)
        print(f"\nwrote {len(keep)} entries to {path}")


if __name__ == "__main__":
    main()
