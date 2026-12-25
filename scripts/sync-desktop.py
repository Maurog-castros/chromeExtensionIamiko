"""Merge the committed extension into the Desktop copy that Chrome loads, keeping its own patches.

python scripts/sync-desktop.py                 sync HEAD now
python scripts/sync-desktop.py --base COMMIT   first run: commit the copy was made from
python scripts/sync-desktop.py --install-hook  sync after each new version on main
"""
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile
import argparse
import json
import os
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
COPY = ROOT.parent / "iamiko-desktop/out/chrome-agent"
RUNTIME = ["manifest.json", "background", "content", "shared", "sidepanel"]
STATE = ".iamiko-sync"
MARK = "# iamiko-sync-desktop"
# Git exports GIT_DIR and GIT_INDEX_FILE to hooks. They must not leak into these calls.
ENV = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}


def git(root, *args):
    result = subprocess.run(["git", "-C", str(root), *args], capture_output=True, env=ENV)
    if result.returncode:
        raise RuntimeError(f"Falló git {args[0]}: {result.stderr.decode('utf8', 'replace').strip()}")
    return result.stdout


def lf(data):
    return data.replace(b"\r\n", b"\n")


def snapshot(root, commit):
    names = git(root, "ls-tree", "-r", "-z", "--name-only", commit, "--", *RUNTIME).decode("utf8").split("\0")
    return {name: lf(git(root, "show", f"{commit}:{name}")) for name in names if name}


def merge_manifest(base, mine, new):
    """Take the new manifest and keep only the permissions added by the copy."""
    base, mine, new = (json.loads(data) for data in (base, mine, new))
    extra = [p for p in mine["permissions"] if p not in base["permissions"] and p not in new["permissions"]]
    new["permissions"] += extra
    return (json.dumps(new, ensure_ascii=False, indent=2) + "\n").encode("utf8")


def merge_text(base, mine, new):
    """Return the three-way merge, or None if both sides changed the same lines."""
    with TemporaryDirectory() as tmp:
        paths = [Path(tmp) / name for name in ("copy", "base", "new")]
        for path, data in zip(paths, (mine, base, new)):
            path.write_bytes(data)
        result = subprocess.run(["git", "merge-file", "-p", *map(str, paths)], capture_output=True, env=ENV)
    return result.stdout if result.returncode == 0 else None


def plan(base, mine, new):
    """Return the files to write (None deletes) and the conflicts."""
    changes, conflicts = {}, []
    for name in sorted(base.keys() | new.keys()):
        old, own, latest = base.get(name), mine.get(name), new.get(name)
        if latest == old or own == latest:
            continue
        if own == old:
            changes[name] = latest
        elif name == "manifest.json" and None not in (old, own, latest):
            changes[name] = merge_manifest(old, own, latest)
        else:
            merged = None if None in (old, own, latest) else merge_text(old, own, latest)
            if merged is None:
                conflicts.append(name)
            else:
                changes[name] = merged
    return changes, conflicts


def sync(root, copy, base=None):
    """Update the copy. Nothing is written if any file conflicts."""
    state = copy / STATE
    base = base or (state.read_text("utf8").strip() if state.exists() else None)
    if not base:
        raise RuntimeError("La copia no registra su commit de origen. Indícalo con --base COMMIT.")
    base = git(root, "rev-parse", "--verify", f"{base}^{{commit}}").decode().strip()
    head = git(root, "rev-parse", "HEAD").decode().strip()
    mine = {p.relative_to(copy).as_posix(): lf(p.read_bytes()) for p in copy.rglob("*") if p.is_file() and p != state}
    changes, conflicts = plan(snapshot(root, base), mine, snapshot(root, head))
    if conflicts:
        raise RuntimeError("Conflicto en " + ", ".join(conflicts) + ". La copia no se modificó.")
    before = json.loads(mine["manifest.json"])["version"]
    if changes:
        backup = root / f"output/chrome-agent-v{before}-{datetime.now():%Y%m%d-%H%M%S-%f}.zip"
        backup.parent.mkdir(exist_ok=True)
        with ZipFile(backup, "w", ZIP_DEFLATED) as archive:
            for path in copy.rglob("*"):
                if path.is_file():
                    archive.write(path, path.relative_to(copy))
        print("Respaldo:", backup)
    # The copy reloads itself when the manifest version changes, so the manifest goes last.
    for name in sorted(changes, key=lambda n: n == "manifest.json"):
        target = copy / name
        if changes[name] is None:
            target.unlink()
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(changes[name])
    state.write_text(head + "\n", "utf8")
    after = json.loads((copy / "manifest.json").read_text("utf8"))["version"]
    print(f"Copia de Desktop: {before} -> {after}, {len(changes)} archivos actualizados.")
    return sorted(changes)


def is_new_version(root, copy):
    if git(root, "branch", "--show-current").decode().strip() != "main":
        return False
    head = json.loads(git(root, "show", "HEAD:manifest.json"))["version"]
    return head != json.loads((copy / "manifest.json").read_text("utf8"))["version"]


def refresh_host(root):
    """Reinstall the native component when its script changed."""
    installed = Path(os.environ["LOCALAPPDATA"]) / "IAmikoBrowser/host/activity.py"
    source = root / "scripts/activity-host.py"
    if installed.exists() and lf(installed.read_bytes()) == lf(source.read_bytes()):
        return
    subprocess.run([sys.executable, str(source), "--install"], check=True)


def install_hook(root):
    folder = Path(git(root, "rev-parse", "--path-format=absolute", "--git-path", "hooks").decode("utf8").strip())
    folder.mkdir(parents=True, exist_ok=True)
    hooks = [folder / name for name in ("post-commit", "post-merge")]
    for hook in hooks:
        if hook.exists() and MARK not in hook.read_text("utf8"):
            raise RuntimeError(f"Ya existe otro hook en {hook}. No se modificó.")
    for hook in hooks:
        hook.write_text(f'#!/bin/sh\n{MARK}\n"{Path(sys.executable).as_posix()}" scripts/sync-desktop.py --hook\n',
            "utf8", newline="\n")
        hook.chmod(0o755)
        print("Hook:", hook)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base")
    parser.add_argument("--install-hook", action="store_true")
    parser.add_argument("--hook", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.install_hook:
        return install_hook(ROOT)
    if args.hook and not ((COPY / "manifest.json").exists() and is_new_version(ROOT, COPY)):
        return
    sync(ROOT, COPY, args.base)
    refresh_host(ROOT)


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf8")
    try:
        main()
    except (RuntimeError, OSError, subprocess.CalledProcessError) as error:
        sys.exit(f"No se sincronizó la copia de Desktop. {error}")
