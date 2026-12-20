"""Run only with an authorized IAMIKO_TOKEN and a synthetic inbox."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from tempfile import TemporaryDirectory
from time import perf_counter
import os

root = os.environ.get("IAMIKO_EXTENSION_ROOT", str(Path(__file__).resolve().parents[1]))
with sync_playwright() as p, TemporaryDirectory(ignore_cleanup_errors=True) as profile:
    ctx = p.chromium.launch_persistent_context(profile, channel="chromium", headless=True,
        args=["--disable-extensions-except="+root, "--load-extension="+root])
    worker = (ctx.service_workers or [ctx.wait_for_event("serviceworker")])[0]
    worker.evaluate("""token => chrome.storage.local.set({settings:{
        token,baseUrl:'https://ia.iamiko.cl/vscode/v1',model:'auto-vscode'}})""", os.environ["IAMIKO_TOKEN"])
    tab = ctx.pages[0]
    tab.route("https://example.test/", lambda route: route.fulfill(content_type="text/html",
        body="<title>Bandeja</title><h1>Referencia AZUL-735</h1>" +
        "".join(f"<div><input type=checkbox aria-label='Correo {i}'>Aviso ficticio {i}</div>" for i in range(50))))
    tab.goto("https://example.test/")
    page = ctx.new_page()
    page.goto(worker.url.split("/background")[0]+"/sidepanel/sidepanel.html")
    page.set_default_timeout(60000)
    for i in range(3):
        page.click("#newChat")
        page.fill("#prompt", "Usa inspect_page una sola vez y dime la referencia del encabezado. Solo lectura. Prueba "+str(i))
        start = perf_counter()
        page.press("#prompt", "Enter")
        page.wait_for_selector("#stop")
        page.wait_for_selector("#send:enabled, .approval-card", state="attached")
        elapsed = round((perf_counter()-start)*1000)
        text = page.locator("#messages").inner_text()
        read = "lectura de página" in text
        ok = read and "AZUL-735" in text and "Atención:" not in text
        print(i+1, elapsed, "ms", "inspect", read, "correct", ok, "error", "Atención:" in text, flush=True)
        if page.locator(".approval-card").count():
            break
    ctx.close()
