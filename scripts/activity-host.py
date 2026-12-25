"""Install or run the Windows native messaging host for IAmiko activity and updates."""
import hashlib
import json
import os
from pathlib import Path
import re
import struct
import subprocess
import sys
from threading import Timer
from urllib.request import Request, urlopen
import winreg
from datetime import date

NAME = "cl.iamiko.activity"
ROOT = Path(os.environ["LOCALAPPDATA"]) / "IAmikoBrowser"
LOGS = ROOT / "logs"
REPO = "Maurog-castros/chromeExtensionIamiko"
REMOTE = f"https://github.com/{REPO}.git"


def origin(folder):
    digest = hashlib.sha256(str(folder.resolve()).encode("utf-16le")).hexdigest()
    ident = "".join(chr(97 + int(n, 16)) for n in digest[:32])
    return f"chrome-extension://{ident}/"


def install(engine=None):
    folder = Path(__file__).resolve().parents[1]
    host = ROOT / "host"
    host.mkdir(parents=True, exist_ok=True)
    script = host / "activity.py"
    script.write_bytes(Path(__file__).read_bytes())
    launcher = host / "activity.cmd"
    launcher.write_text(f'@echo off\n@"{sys.executable}" -I -u "%~dp0activity.py" "%~1"\n', encoding="ascii")
    (host / "checkout.txt").write_text(str(folder), encoding="utf8")
    engine = Path(engine) if engine else folder.parent / "Stockfish/src/stockfish.exe"
    if engine.is_file():
        (host / "engine.txt").write_text(str(engine.resolve()), encoding="utf8")
        print("Motor:", engine.resolve())
    else:
        print("Sin motor de ajedrez. Compílalo con python scripts/build-stockfish.py")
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


def git(checkout, *args):
    result = subprocess.run(["git", "-C", str(checkout), *args], stdin=subprocess.DEVNULL,
        capture_output=True, text=True, encoding="utf8", errors="replace", timeout=60,
        env={**os.environ, "GIT_TERMINAL_PROMPT": "0"}, creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:
        raise RuntimeError(f"Falló git {args[0]}.")
    return result.stdout.strip()


def number(version):
    return tuple(map(int, version.split(".")))


def latest_release():
    request = Request(f"https://api.github.com/repos/{REPO}/releases/latest",
        headers={"Accept": "application/vnd.github+json", "User-Agent": "iamiko-browser-agent"})
    with urlopen(request, timeout=20) as response:
        release = json.load(response)
    tag = release["tag_name"]
    if (not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+", tag) or release["draft"] or release["prerelease"]
            or f"iamiko-browser-agent-{tag}.zip" not in [a["name"] for a in release["assets"]]):
        raise RuntimeError("La última publicación no tiene un paquete válido.")
    return tag


def blocker(checkout):
    if git(checkout, "remote", "get-url", "origin") != REMOTE:
        return "el remoto origin no es el repositorio oficial."
    if git(checkout, "branch", "--show-current") != "main":
        return "la carpeta local no está en la rama main."
    # Untracked files are safe: the merge refuses to overwrite them.
    if git(checkout, "status", "--porcelain", "--untracked-files=no"):
        return "la carpeta local tiene cambios sin confirmar."
    return None


def apply_update(checkout, tag):
    git(checkout, "fetch", "--no-tags", "origin", f"refs/tags/{tag}",
        "refs/heads/main:refs/remotes/origin/main")
    target = git(checkout, "rev-parse", "FETCH_HEAD^{commit}")
    git(checkout, "merge-base", "--is-ancestor", target, "origin/main")
    try:
        git(checkout, "merge-base", "--is-ancestor", "HEAD", target)
    except RuntimeError:
        raise RuntimeError("La rama main local tiene commits que no están en la publicación.") from None
    manifest = json.loads(git(checkout, "show", f"{target}:manifest.json"))
    if "v" + manifest["version"] != tag or manifest["name"] != "IAmiko Browser Agent":
        raise RuntimeError("El manifiesto publicado no coincide con la etiqueta.")
    git(checkout, "merge", "--ff-only", "--no-overwrite-ignore", target)


def update(entry, checkout, caller):
    """Answer an update request. Only the extension loaded from the checkout may use it."""
    try:
        if caller != origin(checkout):
            return {"update": "unsupported"}
        tag = latest_release()
        current = json.loads((checkout / "manifest.json").read_text("utf8"))["version"]
        if number(tag[1:]) <= number(current):
            return {"update": "current"}
        reason = blocker(checkout)
        if entry["type"] == "update-check":
            return {"update": "available", "tag": tag, "blocked": reason}
        if reason:
            raise RuntimeError(f"No se puede instalar: {reason}")
        if entry.get("tag") != tag:
            raise RuntimeError("Se publicó otra versión. Vuelve a abrir el panel.")
        apply_update(checkout, tag)
        return {"update": "applied", "tag": tag}
    except Exception as error:
        return {"update": "error", "message": str(error)}


FEN = re.compile(r"([1-8pnbrqkPNBRQK]+/){7}[1-8pnbrqkPNBRQK]+ [wb] (-|K?Q?k?q?) (-|[a-h][36]) \d{1,3} \d{1,4}")


def analyze(engine, fen, movetime=1500, lines=3):
    """Run one bounded UCI search. The FEN is matched whole so it cannot carry other commands."""
    if not isinstance(fen, str) or not FEN.fullmatch(fen):
        raise ValueError("La posición no es válida.")
    movetime, lines = max(100, min(int(movetime), 5000)), max(1, min(int(lines), 5))
    process = subprocess.Popen([str(engine)], cwd=Path(engine).parent, stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, encoding="utf8",
        creationflags=subprocess.CREATE_NO_WINDOW)
    watchdog = Timer(movetime / 1000 + 15, process.kill)
    watchdog.start()
    try:
        name, depth, found = "Stockfish", 0, {}
        process.stdin.write(f"uci\nsetoption name Threads value 2\nsetoption name Hash value 64\n"
            f"setoption name MultiPV value {lines}\nposition fen {fen}\ngo movetime {movetime}\n")
        process.stdin.flush()
        for row in process.stdout:
            if row.startswith("id name "):
                name = row[8:].strip()
            elif row.startswith("bestmove"):
                process.stdin.write("quit\n")
                process.stdin.flush()
                return {"name": name, "depth": depth, "lines": [found[k] for k in sorted(found)]}
            elif match := re.match(r"info depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+) (?!lowerbound|upperbound).*? pv (.+)", row):
                depth = int(match[1])
                found[int(match[2])] = {match[3]: int(match[4]), "pv": match[5].split()}
        raise RuntimeError("El motor se cerró sin responder. Comprueba su red con python scripts/build-stockfish.py")
    finally:
        watchdog.cancel()
        if process.poll() is None:
            try:
                process.wait(2)
            except subprocess.TimeoutExpired:
                process.kill()
        process.stdin.close()
        process.stdout.close()


def chess(entry):
    try:
        config = Path(__file__).with_name("engine.txt")
        if not config.exists():
            raise RuntimeError("No hay motor configurado. Compila Stockfish y repite la instalación del componente.")
        return analyze(config.read_text("utf8"), entry.get("fen"), entry.get("movetime", 1500), entry.get("lines", 3))
    except Exception as error:
        return {"error": str(error)}


def send(reply):
    data = json.dumps(reply, separators=(",", ":")).encode()
    sys.stdout.buffer.write(struct.pack("<I", len(data)) + data)
    sys.stdout.buffer.flush()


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
        if entry.get("type") in ("update-check", "update-apply"):
            checkout = Path(Path(__file__).with_name("checkout.txt").read_text("utf8"))
            send(update(entry, checkout, sys.argv[1] if len(sys.argv) > 1 else ""))
            continue
        if entry.get("type") == "chess-engine":
            send(chess(entry))
            continue
        fields = "time version run event request control tool ok ms action scope verified notice denied".split()
        row = {k: entry[k] for k in fields if k in entry and isinstance(entry[k], (str, int, float))}
        for key in ("before", "after", "gmail"):
            counts = entry.get(key)
            if isinstance(counts, dict):
                row[key] = {k: counts[k] for k in ("rows", "selected") if type(counts.get(k)) is int}
        with (LOGS / f"activity-{date.today()}.jsonl").open("ab") as log:
            log.write((json.dumps(row, separators=(",", ":")) + "\n").encode())
        send({"ok": True})


if __name__ == "__main__":
    install(*sys.argv[2:3]) if sys.argv[1:2] == ["--install"] else serve()
