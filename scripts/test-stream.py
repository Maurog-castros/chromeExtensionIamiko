from goal_fixture import mock_goals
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
      self.fetch = async () => new Response(new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Listo"}}]}\n\ndata: [DONE]\n\n'));
        }
      }));
    }""")
    mock_goals(worker,"chat")
    page = ctx.pages[0]
    page.set_default_timeout(3000)
    page.goto(worker.url.split("/background")[0]+"/sidepanel/sidepanel.html")
    for i in range(5):
        page.fill("#prompt", "Prueba "+str(i))
        start = perf_counter()
        page.press("#prompt", "Enter")
        page.get_by_text("Listo", exact=True).nth(i).wait_for()
        page.wait_for_selector("#send:enabled", state="attached")
        print(round((perf_counter()-start)*1000), "ms")
    worker.evaluate("self.fetch = async () => new Response(new ReadableStream())")
    page.fill("#prompt", "Sin respuesta")
    start = perf_counter()
    page.press("#prompt", "Enter")
    page.get_by_text("IAmiko dejó de responder", exact=False).wait_for(timeout=32000)
    page.wait_for_selector("#send:enabled", state="attached")
    print("idle", round(perf_counter()-start, 2), "s")
    worker.evaluate("self.fetch = async () => new Response('data: [DONE]\\n\\n')")
    page.fill("#prompt", "Reintento")
    page.press("#prompt", "Enter")
    page.get_by_text("respuesta vacía", exact=False).wait_for()
    page.wait_for_selector("#send:enabled", state="attached")
    assert worker.evaluate("async () => !Object.keys(await chrome.storage.session.get(null)).some(k => k.startsWith('run:'))")
    ctx.close()
