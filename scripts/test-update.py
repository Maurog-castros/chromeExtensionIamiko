"""Check the update prompt shown when the side panel opens."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from tempfile import TemporaryDirectory
from shutil import copytree, copyfile
import json

# The native host is simulated; scripts/test-host-update.py covers the real one.
STUB = """(() => {
  if (!globalThis.chrome?.runtime?.getManifest) return;
  window.calls = [];
  chrome.runtime.sendNativeMessage = async (host, message) => {
    calls.push(message);
    const reply = JSON.parse(localStorage.reply || '{"update":"current"}');
    return message.type === "update-apply" ? JSON.parse(localStorage.applied) : reply;
  };
  chrome.runtime.reload = () => { window.reloaded = true; };
})()"""

with sync_playwright() as pw, TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    root = Path(tmp)/"extension"
    root.mkdir()
    for directory in ["background","shared","sidepanel","content"]:
        copytree(directory,root/directory)
    manifest = root/"manifest.json"
    copyfile("manifest.json",manifest)
    current = json.loads(manifest.read_text())["version"]
    ctx = pw.chromium.launch_persistent_context(Path(tmp)/"profile",channel="chromium",headless=True,
        ignore_default_args=["--disable-extensions"],args=["--enable-unsafe-extension-debugging"])
    cdp=ctx.browser.new_browser_cdp_session()
    cdp.send("Extensions.loadUnpacked",{"path":str(root)})
    worker = (ctx.service_workers or [ctx.wait_for_event("serviceworker",timeout=4000)])[0]
    url = worker.url.split("/background")[0]+"/sidepanel/sidepanel.html"
    page=ctx.new_page()
    page.add_init_script(STUB)
    card=page.locator("#updateCard")

    # wait_for_function needs eval, which the extension CSP forbids.
    def wait_for(expression):
        for _ in range(50):
            if page.evaluate(expression):
                return
            page.wait_for_timeout(100)
        raise AssertionError("Timed out: "+expression)

    def open_panel(reply, applied=None):
        page.goto(url)
        page.evaluate("([r,a])=>{localStorage.reply=r;localStorage.applied=a}",[json.dumps(reply),json.dumps(applied)])
        page.reload()
        wait_for("window.calls.length")
        page.wait_for_timeout(200)

    open_panel({"update":"current"})
    assert not card.count()
    available={"update":"available","tag":"v9.9.9","blocked":None}

    open_panel(available,{"update":"applied","tag":"v9.9.9"})
    for width in (300, 390):
        page.set_viewport_size({"width":width,"height":600})
        assert card.is_visible() and "v9.9.9" in card.inner_text()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    card.get_by_text("Ahora no").click()
    assert not card.count() and page.evaluate("calls.length")==1
    page.reload()
    card.get_by_role("button",name="Actualizar").click()
    wait_for("window.reloaded")
    assert page.evaluate("calls.at(-1)")=={"type":"update-apply","tag":"v9.9.9"}

    open_panel(available,{"update":"error","message":"Falló git fetch."})
    card.get_by_role("button",name="Actualizar").click()
    card.get_by_text("Falló git fetch.").wait_for()
    assert not page.evaluate("window.reloaded")

    open_panel({**available,"blocked":"la carpeta local tiene cambios sin confirmar."})
    assert "sin confirmar" in card.inner_text()
    assert not card.get_by_role("button",name="Actualizar").count()

    # An older native component acknowledges any message without update data.
    open_panel({"ok":True})
    assert not card.count()
    page.click("#openSettings")
    assert "No se pudo comprobar" in page.locator("#extensionVersion").inner_text()

    data = json.loads(manifest.read_text())
    data["version"] = "9.9.9"
    manifest.write_text(json.dumps(data))
    page.reload()
    card.get_by_role("button",name="Recargar").click()
    wait_for("window.reloaded")
    assert not page.evaluate("calls.length")
    assert page.locator("#extensionVersion").text_content()==f"Versión {current}"
    print("PASS update prompt, dismissal, errors and reload")
    ctx.close()
