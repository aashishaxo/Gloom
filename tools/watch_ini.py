"""Print every value that changes in an .ini file, with the time, until stopped.

Used while the Cosmic Byte app is being clicked through, to see which saved setting each click
changes. Read-only: it never writes the file.

Usage: python -I tools/watch_ini.py "C:/Program Files (x86)/Cosmic Byte/skins/config/config.ini" [--interval 0.25]
"""
import configparser
import datetime
import sys
import time


def values(path):
    """{(section, key): value} for every key in the file; None if the file can't be read right now."""
    try:
        with open(path, "rb") as fh:
            text = fh.read().decode("latin-1")  # the profile names are GBK; latin-1 never fails
    except OSError:
        return None
    parser = configparser.ConfigParser(strict=False, interpolation=None, comment_prefixes=(";", "//"))
    parser.optionxform = str  # keep the app's key case
    try:
        parser.read_string(text)
    except configparser.Error:
        return None  # caught mid-write; try again next tick
    return {(s, k): v for s in parser.sections() for k, v in parser.items(s, raw=True)}


def main():
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    path = sys.argv[1]
    interval = float(sys.argv[sys.argv.index("--interval") + 1]) if "--interval" in sys.argv else 0.25
    prev = values(path)
    stamp = lambda: datetime.datetime.now().strftime("%H:%M:%S.%f")[:10]
    print(f"{stamp()} watching {path} ({0 if prev is None else len(prev)} keys)")
    while True:
        time.sleep(interval)
        now = values(path)
        if now is None or prev is None:
            prev = now if now is not None else prev
            continue
        for key in sorted(set(prev) | set(now)):
            if prev.get(key) != now.get(key):
                print(f"{stamp()} [{key[0]}] {key[1]} {prev.get(key)} -> {now.get(key)}")
        prev = now


if __name__ == "__main__":
    main()
