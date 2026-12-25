from pathlib import Path
from playwright.sync_api import sync_playwright
from tempfile import TemporaryDirectory
from time import perf_counter

root = str(Path(__file__).resolve().parents[1])
with sync_playwright() as p, TemporaryDirectory(ignore_cleanup_errors=True) as profile:
    ctx = p.chromium.launch_persistent_context(profile, channel="chromium", headless=True,
        args=["--disable-extensions-except="+root, "--load-extension="+root])
    worker = (ctx.service_workers or [ctx.wait_for_event("serviceworker")])[0]
    worker.evaluate(r"""async () => {
      await chrome.storage.local.set({settings:{token:"fake",baseUrl:"https://example.test"}});
    }""")
    page = ctx.pages[0]
    page.set_default_timeout(3000)
    page.goto(worker.url.split("/background")[0]+"/sidepanel/sidepanel.html")
    page.clock.install()
    worker.evaluate("self.fetch = async () => new Response(new ReadableStream())")
    page.fill("#prompt", "Simular pérdida del agente")
    page.press("#prompt", "Enter")
    page.wait_for_selector("#stop")
    page.wait_for_timeout(250)
    page.clock.fast_forward(121000)
    page.get_by_text("Se perdió el contacto", exact=False).wait_for()
    page.wait_for_selector("#send:enabled", state="attached")
    print("PASS panel recovery")
    ctx.close()
