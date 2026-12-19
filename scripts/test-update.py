from pathlib import Path
from playwright.sync_api import sync_playwright
from tempfile import TemporaryDirectory
from shutil import copytree, copyfile
import json, time

with sync_playwright() as pw, TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    root = Path(tmp)/"extension"
    root.mkdir()
    for directory in ["background","shared","sidepanel","content"]:
        copytree(directory,root/directory)
    manifest = root/"manifest.json"
    copyfile("manifest.json",manifest)
    ctx = pw.chromium.launch_persistent_context(Path(tmp)/"profile",channel="chromium",headless=True,
        ignore_default_args=["--disable-extensions"],args=["--enable-unsafe-extension-debugging"])
    cdp=ctx.browser.new_browser_cdp_session()
    cdp.send("Extensions.loadUnpacked",{"path":str(root)})
    worker = (ctx.service_workers or [ctx.wait_for_event("serviceworker",timeout=4000)])[0]
    ctx.pages[0].wait_for_timeout(500)
    print(worker.evaluate("chrome.management?.getSelf?.().then(x=>x.installType)"))
    assert worker.evaluate("chrome.alarms.get('iamiko-local-version')"), "missing alarm"
    worker.evaluate("chrome.storage.local.set({testValue:42})")
    data = json.loads(manifest.read_text())
    data["version"] = "9.9.9"
    manifest.write_text(json.dumps(data))
    url = worker.url.split("/background")[0]+"/sidepanel/sidepanel.html"
    worker.evaluate("chrome.alarms.create('iamiko-local-version',{when:Date.now()+300})")
    ctx.pages[0].wait_for_timeout(2000)
    page=ctx.new_page()
    page.goto(url)
    assert page.evaluate("chrome.runtime.getManifest().version")=="9.9.9"
    assert page.evaluate("chrome.storage.local.get('testValue')")=={"testValue":42}
    assert page.evaluate("chrome.alarms.get('iamiko-local-version')")
    for width in (300, 390):
        page.set_viewport_size({"width":width,"height":600})
        page.click("#openSettings")
        version=page.locator("#extensionVersion")
        assert version.is_visible() and version.inner_text()=="Versión 9.9.9"
        assert page.locator("#settingsDialog").evaluate("d => d.scrollWidth <= d.clientWidth")
        page.click("#closeSettings")
    print("PASS reload, storage and settings version")
    ctx.close()
