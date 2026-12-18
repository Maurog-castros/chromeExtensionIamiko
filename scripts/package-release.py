"""Build the extension exclusively from tracked runtime files."""
from pathlib import Path
from subprocess import check_output
from zipfile import ZipFile, ZIP_DEFLATED
import json, os

version = json.loads(Path("manifest.json").read_text())["version"]
assert version == json.loads(Path("package.json").read_text())["version"]
assert os.environ.get("GITHUB_REF_NAME", "v"+version) == "v"+version
files = check_output(["git","ls-files","manifest.json","background","shared","content","sidepanel"], text=True).splitlines()
out = Path(f"output/iamiko-browser-agent-v{version}.zip")
out.parent.mkdir(exist_ok=True)
with ZipFile(out,"w",ZIP_DEFLATED) as archive:
    for file in files:
        if file != "shared/LICENSE.deepseek" and Path(file).suffix not in {".js",".html",".css"} and file != "manifest.json":
            raise ValueError(file)
        archive.write(file)
with ZipFile(out) as archive:
    assert archive.testzip() is None
    assert {"manifest.json","background/local-update.js","background/completion.js","shared/LICENSE.deepseek"}.issubset(archive.namelist())
print(out)
