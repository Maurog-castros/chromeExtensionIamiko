from playwright.sync_api import sync_playwright
from pathlib import Path
import tempfile

root = str(Path.cwd())
with sync_playwright() as p, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
    ctx = p.chromium.launch_persistent_context(d, channel="chromium", headless=True,
        args=["--disable-extensions-except="+root, "--load-extension="+root])
    worker = (ctx.service_workers or [ctx.wait_for_event("serviceworker")])[0]
    page = ctx.pages[0]
    page.route("https://example.test/", lambda route: route.fulfill(
        content_type="text/html", body='<body style="height:5000px">Test</body>'))
    page.goto("https://example.test/")
    worker.evaluate(r"""async () => {
      await chrome.storage.local.set({settings:{token:"fake",baseUrl:"https://example.test",model:"test"}});
      self.fetch = async (_, opts) => {
        const messages = JSON.parse(opts.body).messages;
        const results = messages.slice(messages.findLastIndex(m=>m.role==="user")+1)
          .filter(m=>m.role==="tool").map(m=>JSON.parse(m.content));
        const call = index => ({index,id:crypto.randomUUID(),type:"function",
          function:{name:"scroll",arguments:'{"direction":"down"}'}});
        const delta = results.some(r=>r.denied) ? {content:"Rechazado"} :
          results.length===3 ? {content:"Terminado"} :
          {tool_calls:results.length ? [call(0)] : [call(0),call(1)]};
        return new Response('data: '+JSON.stringify({choices:[{delta}]})+'\n\ndata: [DONE]\n\n');
      };
    }""")
    panel = ctx.new_page()
    panel.set_default_timeout(4000)
    panel.goto(worker.url.split("/background")[0]+"/sidepanel/sidepanel.html")
    panel.clock.install()
    for choice, expected in [(".approve","Terminado"), ("button:first-child","Rechazado")]:
        panel.fill("#prompt", "Desplaza la pagina")
        panel.press("#prompt", "Enter")
        panel.wait_for_selector(".approval-actions")
        panel.clock.fast_forward(46000)
        panel.click(".approval-actions "+choice)
        panel.get_by_text(expected, exact=True).wait_for()
        assert panel.locator(".approval-card").count() == 0
    page.wait_for_function("scrollY > 0", timeout=3000)
    ctx.close()
    print("OK approval and rejection")
