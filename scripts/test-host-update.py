"""Exercise the native update logic against temporary Git repositories."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from tempfile import TemporaryDirectory
import json, subprocess

spec = spec_from_file_location("host", Path(__file__).with_name("activity-host.py"))
host = module_from_spec(spec)
spec.loader.exec_module(host)


def git(folder, *args):
    subprocess.run(["git", "-C", str(folder), "-c", "user.name=t", "-c", "user.email=t@example.com", *args],
        check=True, capture_output=True)


def commit(folder, version):
    (folder / "manifest.json").write_text(json.dumps(dict(name="IAmiko Browser Agent", version=version)))
    git(folder, "add", "manifest.json")
    git(folder, "commit", "-m", version)


with TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    remote, clone = Path(tmp) / "remote", Path(tmp) / "clone"
    remote.mkdir()
    git(remote, "init", "-b", "main")
    commit(remote, "1.0.0")
    git(tmp, "clone", str(remote), str(clone))
    host.REMOTE = str(remote)
    host.latest_release = lambda: "v1.0.0"
    caller = host.origin(clone)
    call = lambda kind, who=caller, **extra: host.update({"type": kind, **extra}, clone, who)
    version = lambda: json.loads((clone / "manifest.json").read_text())["version"]

    assert call("update-check") == {"update": "current"}
    commit(remote, "1.1.0")
    git(remote, "tag", "-a", "v1.1.0", "-m", "v1.1.0")
    host.latest_release = lambda: "v1.1.0"
    assert call("update-check", "chrome-extension://other/") == {"update": "unsupported"}
    assert call("update-apply", "chrome-extension://other/", tag="v1.1.0") == {"update": "unsupported"}

    (clone / "untracked.txt").write_text("x")
    assert call("update-check") == {"update": "available", "tag": "v1.1.0", "blocked": None}
    assert version() == "1.0.0", "a check must not modify the checkout"

    original = (clone / "manifest.json").read_bytes()
    (clone / "manifest.json").write_bytes(original + b"\n")
    assert "sin confirmar" in call("update-check")["blocked"]
    assert call("update-apply", tag="v1.1.0")["update"] == "error"
    (clone / "manifest.json").write_bytes(original)

    git(clone, "switch", "-c", "other")
    assert "rama main" in call("update-check")["blocked"]
    git(clone, "switch", "main")
    assert call("update-apply", tag="v9.0.0")["update"] == "error"
    assert version() == "1.0.0"

    assert call("update-apply", tag="v1.1.0") == {"update": "applied", "tag": "v1.1.0"}
    assert version() == "1.1.0" and (clone / "untracked.txt").exists()

    (clone / "local.txt").write_text("x")
    git(clone, "add", "local.txt")
    git(clone, "commit", "-m", "local")
    commit(remote, "1.2.0")
    git(remote, "tag", "v1.2.0")
    host.latest_release = lambda: "v1.2.0"
    assert "commits" in call("update-apply", tag="v1.2.0")["message"]
    assert version() == "1.1.0"
print("PASS check, blocked states, fast-forward and divergence")
