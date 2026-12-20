"""Record what the Cosmic Byte app writes to the Orcus for chosen settings, one step at a time.

For each step it edits the app's config.ini (the original values plus that step's changes only),
records USB traffic while the app starts (the app uploads its whole saved settings at launch),
closes the app and decodes the last upload. The mouse is only ever written by the vendor app
itself. config.ini is backed up first and always restored; the app is then started once more so
the mouse is back to the user's own settings.

Steps file: [{"label": "bright-3", "set": {"ShareData.LED_BRIGHT": "3"}}, ...]
Usage: python -I tools/orcus_sweep.py --hub 1 --device 3 --steps steps.json --out captures/sweep-x [--wait 15] [--dry-run]
"""
import difflib
import hashlib
import importlib.util
import json
import os
import pathlib
import re
import subprocess
import sys
import time

APP_DIR = pathlib.Path(r"C:\Program Files (x86)\Cosmic Byte")
APP = APP_DIR / "Gaming Mouse 3.0.exe"
CONFIG = APP_DIR / "skins" / "config" / "config.ini"
USBPCAP = pathlib.Path(os.environ["APPDATA"]) / "Wireshark" / "extcap" / "USBPcapCMD.exe"
ROOT = pathlib.Path(__file__).resolve().parent.parent
BACKUP = ROOT / "captures" / "config.ini.bak"
SECTIONS = ("ShareData", "Config0")

_spec = importlib.util.spec_from_file_location("orcus_decode", pathlib.Path(__file__).with_name("orcus_decode.py"))
decode = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(decode)


def set_value(text, section, key, value):
    """Return text with KEY=value replaced inside [section]; every other byte is kept."""
    head = re.search(rf"^\[{re.escape(section)}\][^\r\n]*", text, re.M)
    if not head:
        raise KeyError(f"no [{section}] section")
    end = re.compile(r"^\[", re.M).search(text, head.end())
    stop = end.start() if end else len(text)
    line = re.compile(rf"^{re.escape(key)}=([^\r\n]*)", re.M).search(text, head.end(), stop)
    if not line:
        raise KeyError(f"no {key} in [{section}]")
    return text[:line.start(1)] + str(value) + text[line.end(1):]


def apply_step(original, step):
    text = original
    for name, value in step["set"].items():
        section, key = name.split(".", 1)
        if section not in SECTIONS:
            raise ValueError(f"{name}: only {SECTIONS} may be changed")
        text = set_value(text, section, key, value)
    return text


def section_values(text, section="ShareData"):
    head = re.search(rf"^\[{re.escape(section)}\][^\r\n]*", text, re.M)
    end = re.compile(r"^\[", re.M).search(text, head.end())
    body = text[head.end():end.start() if end else len(text)]
    return dict(re.findall(r"^([A-Za-z0-9_]+)=([^\r\n]*)", body, re.M))


def app_running():
    out = subprocess.run(["tasklist", "/FI", f"IMAGENAME eq {APP.name}", "/NH"],
                         capture_output=True, text=True).stdout
    return APP.name.lower() in out.lower()


def stop_app():
    subprocess.run(["taskkill", "/F", "/IM", APP.name], capture_output=True)
    for _ in range(20):
        if not app_running():
            return
        time.sleep(0.25)
    raise RuntimeError("the Cosmic Byte app did not close")


def run_app(wait):
    subprocess.Popen([str(APP)], cwd=str(APP_DIR))
    time.sleep(wait)
    stop_app()


def start_capture(hub, device, pcap):
    """Record the mouse until stopped. USBPcapCMD can take a few seconds to start listening."""
    cap = subprocess.Popen([str(USBPCAP), "-d", f"\\\\.\\USBPcap{hub}", "--devices", str(device),
                            "--inject-descriptors", "-o", str(pcap)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(4)
    return cap


def stop_capture(cap):
    subprocess.run(["taskkill", "/PID", str(cap.pid), "/T", "/F"], capture_output=True)
    cap.wait()
    time.sleep(0.5)


def step_uploads(pcap, launches):
    """For each launch time, the uploads that started after it and before the next launch."""
    found = decode.uploads(str(pcap), with_complete=True) if pcap.exists() else []
    bounds = launches + [float("inf")]
    return [[(img, ok) for start, img, ok in found if bounds[i] <= start < bounds[i + 1]]
            for i in range(len(launches))]


def main():
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    arg = lambda name, default=None: sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default
    steps = json.loads(pathlib.Path(arg("--steps")).read_text(encoding="utf-8"))
    out = pathlib.Path(arg("--out"))
    wait = float(arg("--wait", "15"))
    original_bytes = CONFIG.read_bytes()
    original = original_bytes.decode("latin-1")
    texts = [apply_step(original, s) for s in steps]  # fails before anything runs if a key is wrong

    if "--dry-run" in sys.argv:
        for step, text in zip(steps, texts):
            print(f"== {step['label']}")
            sys.stdout.writelines(difflib.unified_diff(original.splitlines(True), text.splitlines(True), n=0))
        return

    hub, device = int(arg("--hub")), int(arg("--device"))
    if app_running():
        sys.exit("Close the Cosmic Byte app first.")
    if BACKUP.exists():
        sys.exit(f"{BACKUP} exists: a previous sweep did not restore config.ini. Check it by hand.")
    BACKUP.write_bytes(original_bytes)
    pcap = out.parent / f"{out.name}.pcap"
    launches = []
    cap = start_capture(hub, device, pcap)
    try:
        for n, (step, text) in enumerate(zip(steps, texts)):
            CONFIG.write_bytes(text.encode("latin-1"))
            launches.append(time.time())
            run_app(wait)
            print(f"{n:02d} {step['label']}: app run done")
        stop_capture(cap)
        cap = None
        results = []
        for n, (step, text, ups) in enumerate(zip(steps, texts, step_uploads(pcap, launches))):
            image, complete = (ups[-1] if ups else ({}, False))
            if len(ups) != 1:
                complete = False  # none recorded, or more than one: don't trust this step
            results.append({"label": step["label"], "set": step["set"], "config": section_values(text),
                            "image": {f"0x{a:04x}": f"{v:02x}" for a, v in sorted(image.items())},
                            "complete": complete, "uploads": len(ups)})
            base = results[0]["image"]
            changed = {a: (base.get(a), v) for a, v in results[-1]["image"].items() if base.get(a) != v}
            state = "complete" if complete else f"NOT USABLE ({len(ups)} uploads)"
            print(f"{n:02d} {step['label']}: {len(image)} bytes, {state}; vs first: "
                  + (", ".join(f"{a} {o}->{v}" for a, (o, v) in changed.items()) or "no change"))
        out.with_suffix(".json").write_text(json.dumps(results, indent=1), encoding="utf-8")
    finally:
        if cap is not None:
            stop_capture(cap)
        if app_running():
            stop_app()
        CONFIG.write_bytes(original_bytes)
        if hashlib.sha256(CONFIG.read_bytes()).digest() == hashlib.sha256(original_bytes).digest():
            BACKUP.unlink()
            print("config.ini restored; starting the app once so the mouse gets its own settings back")
            run_app(wait)
        else:
            print(f"config.ini NOT restored: the original is in {BACKUP}")


if __name__ == "__main__":
    main()
