"""Exercise the Desktop copy sync against a temporary Git repository."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from tempfile import TemporaryDirectory
import json, shutil, subprocess

spec = spec_from_file_location("sync", Path(__file__).with_name("sync-desktop.py"))
tool = module_from_spec(spec)
spec.loader.exec_module(tool)


def git(*args):
    return subprocess.run(["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@example.com",
        "-c", "core.autocrlf=false", *args], check=True, capture_output=True, text=True, env=tool.ENV).stdout.strip()


def release(version, permissions=("tabs",)):
    (repo / "manifest.json").write_text(json.dumps(dict(name="x", version=version, permissions=list(permissions))))
    git("add", "-A")
    git("commit", "-m", version)
    return git("rev-parse", "HEAD")


def files():
    return {p.relative_to(copy).as_posix(): p.read_bytes() for p in copy.rglob("*") if p.is_file()}


def fails(text, *args):
    before = files()
    try:
        tool.sync(repo, copy, *args)
    except RuntimeError as error:
        assert text in str(error), error
    else:
        raise AssertionError("expected a failure")
    assert files() == before, "a failed sync must not modify the copy"


with TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    repo, copy = Path(tmp) / "repo", Path(tmp) / "copy"
    (repo / "background").mkdir(parents=True)
    git("init", "-b", "main")
    worker, old = repo / "background/worker.js", repo / "background/old.js"
    worker.write_bytes(b"one\ntwo\nthree\nfour\nfive\n")
    old.write_bytes(b"old\n")
    first = release("1.0.0")
    shutil.copytree(repo, copy, ignore=shutil.ignore_patterns(".git"))
    # Patches owned by the copy, one of them with Windows line endings.
    (copy / "background/worker.js").write_bytes(b"bridge\r\none\r\ntwo\r\nthree\r\nfour\r\nfive\r\n")
    (copy / "background/bridge.js").write_bytes(b"bridge\n")
    (copy / "manifest.json").write_text(json.dumps(dict(name="x", version="1.0.0", permissions=["tabs", "alarms"])))

    fails("--base")
    assert not tool.is_new_version(repo, copy)
    worker.write_bytes(b"one\ntwo\nthree\nfour\nFIVE\n")
    old.unlink()
    (repo / "background/new.js").write_bytes(b"new\n")
    (repo / "secret.txt").write_text("outside the runtime")
    second = release("1.1.0", ("tabs", "storage"))
    assert tool.is_new_version(repo, copy)
    git("switch", "-c", "other")
    assert not tool.is_new_version(repo, copy)
    git("switch", "main")

    tool.sync(repo, copy, first)
    manifest = json.loads((copy / "manifest.json").read_text())
    assert manifest["version"] == "1.1.0" and manifest["permissions"] == ["tabs", "storage", "alarms"], manifest
    assert (copy / "background/worker.js").read_bytes() == b"bridge\none\ntwo\nthree\nfour\nFIVE\n"
    assert set(files()) == {"manifest.json", "background/worker.js", "background/bridge.js", "background/new.js", tool.STATE}
    assert (copy / tool.STATE).read_text().strip() == second
    assert len(list((repo / "output").glob("*.zip"))) == 1
    assert tool.sync(repo, copy) == [], "a second sync has nothing to do"

    (copy / "background/worker.js").write_bytes(b"bridge\nMINE\ntwo\nthree\nfour\nFIVE\n")
    worker.write_bytes(b"THEIRS\ntwo\nthree\nfour\nFIVE\n")
    release("1.2.0")
    fails("background/worker.js")

    tool.install_hook(repo)
    tool.install_hook(repo)
    hook = repo / ".git/hooks/post-commit"
    assert "--hook" in hook.read_text()
    hook.write_text("#!/bin/sh\n")
    try:
        tool.install_hook(repo)
    except RuntimeError:
        assert hook.read_text() == "#!/bin/sh\n"
    else:
        raise AssertionError("a foreign hook must be kept")
print("PASS merge, own patches, conflicts, branches and hooks")
