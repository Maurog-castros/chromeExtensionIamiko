from goal_fixture import mock_goals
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
    mock_goals(worker,"read")
    panel = ctx.new_page()
    panel.set_default_timeout(4000)
    panel.goto(worker.url.split("/background")[0]+"/sidepanel/sidepanel.html")
    panel.clock.install()
    def send():
        panel.fill("#prompt", "Desplaza la pagina")
        panel.press("#prompt", "Enter")

    def decide(choice):
        panel.wait_for_selector(".approval-actions")
        panel.clock.fast_forward(46000)
        panel.click(".approval-actions "+choice)
        panel.wait_for_selector("#send:enabled", state="attached")

    send()
    decide(".approve")
    panel.get_by_text("Terminado", exact=True).wait_for()
    page.wait_for_function("scrollY > 0", timeout=3000)
    for i in range(1, 3):
        if i == 2:
            panel.reload()
            panel.get_by_text("Terminado", exact=True).first.wait_for()
        send()
        panel.get_by_text("Terminado", exact=True).nth(i).wait_for()
        assert panel.locator(".approval-card").count() == 0

    other = ctx.new_page()
    other.route("https://other.test/", lambda route: route.fulfill(
        content_type="text/html", body="<body style='height:5000px'>Other</body>"))
    other.goto("https://other.test/")
    other.bring_to_front()
    send()
    decide("button:first-child")
    panel.get_by_text("Rechazado", exact=True).wait_for()
    assert other.evaluate("scrollY") == 0
    send()
    decide(".approve")
    other.wait_for_function("scrollY > 0",timeout=3000)
    panel.click("#openSettings")
    panel.click("#revokeApproval")
    panel.wait_for_selector("#revokeApproval",state="hidden")
    panel.click("#closeSettings")
    send()
    decide(".approve")
    panel.click("#newChat")
    send()
    decide("button:first-child")
    panel.get_by_text("Rechazado", exact=True).wait_for()
    ctx.close()
    print("PASS multi-turn approval, panel reload, separate tabs, rejection, revocation and new chat")
