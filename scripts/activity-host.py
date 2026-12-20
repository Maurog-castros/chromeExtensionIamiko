"""Install or run the Windows native messaging host for IAmiko activity."""
import hashlib
import json
import os
from pathlib import Path
import struct
import sys
import winreg
from datetime import date

NAME = "cl.iamiko.activity"
ROOT = Path(os.environ["LOCALAPPDATA"]) / "IAmikoBrowser"
LOGS = ROOT / "logs"


def origin(folder):
    digest = hashlib.sha256(str(folder.resolve()).encode("utf-16le")).hexdigest()
    ident = "".join(chr(97 + int(n, 16)) for n in digest[:32])
    return f"chrome-extension://{ident}/"


def install():
    folder = Path(__file__).resolve().parents[1]
    host = ROOT / "host"
    host.mkdir(parents=True, exist_ok=True)
    script = host / "activity.py"
    script.write_bytes(Path(__file__).read_bytes())
    launcher = host / "activity.cmd"
    launcher.write_text(f'@echo off\n@"{sys.executable}" -I -u "%~dp0activity.py"\n', encoding="ascii")
    manifest = host / "activity.json"
    manifest.write_text(json.dumps(dict(name=NAME, description="IAmiko local activity",
        path=str(launcher), type="stdio", allowed_origins=[
            origin(folder), origin(folder.parent / "iamiko-desktop/out/chrome-agent")
        ])), encoding="utf8")
    for browser in [r"Google\Chrome", "Chromium"]:
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER,
                rf"Software\{browser}\NativeMessagingHosts\{NAME}") as key:
            winreg.SetValueEx(key, "", 0, winreg.REG_SZ, str(manifest))
    print(LOGS)


def serve():
    import msvcrt
    for stream in [sys.stdin, sys.stdout]:
        msvcrt.setmode(stream.fileno(), os.O_BINARY)
    LOGS.mkdir(parents=True, exist_ok=True)
    while header := sys.stdin.buffer.read(4):
        size, = struct.unpack("<I", header)
        if size > 16 * 1024 * 1024:
            return
        payload = bytearray()
        while len(payload) < size:
            chunk = sys.stdin.buffer.read(size - len(payload))
            if not chunk:
                return
            payload.extend(chunk)
        entry = json.loads(payload)
        fields = "time version run event request control tool ok ms action scope verified notice denied".split()
        row = {k: entry[k] for k in fields if k in entry and isinstance(entry[k], (str, int, float))}
        for key in ("before", "after", "gmail"):
            counts = entry.get(key)
            if isinstance(counts, dict):
                row[key] = {k: counts[k] for k in ("rows", "selected") if type(counts.get(k)) is int}
        with (LOGS / f"activity-{date.today()}.jsonl").open("ab") as log:
            log.write((json.dumps(row, separators=(",", ":")) + "\n").encode())
        reply = b'{"ok":true}'
        sys.stdout.buffer.write(struct.pack("<I", len(reply)) + reply)
        sys.stdout.buffer.flush()


if __name__ == "__main__":
    install() if sys.argv[1:] == ["--install"] else serve()
