"""Ask about a page and check the thumbnail, the image sent to the model and the saved chat."""
from goal_fixture import mock_goals
from pathlib import Path
from playwright.sync_api import sync_playwright
from tempfile import TemporaryDirectory
import sys

root = str(Path(__file__).resolve().parents[1])
with sync_playwright() as p, TemporaryDirectory(ignore_cleanup_errors=True) as profile:
    ctx = p.chromium.launch_persistent_context(profile, channel="chromium", headless=True,
        no_viewport=True,
        args=["--disable-extensions-except="+root, "--load-extension="+root, "--window-size=1440,900"])
    worker = (ctx.service_workers or [ctx.wait_for_event("serviceworker")])[0]
    worker.evaluate(r"""async () => {
      await chrome.storage.local.set({settings:{token:"fake",baseUrl:"https://example.test",model:"test"}});
      self.sent = [];
      self.fetch = async (_, opts) => {
        const {messages} = JSON.parse(opts.body);
        self.sent.push(messages);
        const delta = messages.some(m=>m.role==="tool") ? {content:"Veo el aviso de la reunión. Puedo abrir el calendario."} :
          {tool_calls:[{index:0,id:"c1",type:"function",function:{name:"inspect_page",arguments:"{}"}}]};
        return new Response('data: '+JSON.stringify({choices:[{delta}]})+'\n\ndata: [DONE]\n\n');
      };
    }""")
    mock_goals(worker, "read")
    page = ctx.pages[0]
    page.route("https://example.test/aviso", lambda route: route.fulfill(content_type="text/html",
        body="<meta charset=utf-8><title>Aviso</title><body style='margin:0;background:rgb(0,128,0);color:white;font:60px sans-serif'>Reunión el lunes a las 10</body>"))
    page.goto("https://example.test/aviso")
    panel = ctx.new_page()
    panel.set_default_timeout(8000)
    panel.set_viewport_size({"width":380,"height":650})
    panel.goto(worker.url.split("/background")[0]+"/sidepanel/sidepanel.html")

    def ask(text, answers):
        # The panel is a tab here, so bring the page to the front as in a real side panel.
        panel.fill("#prompt", text)
        page.bring_to_front()
        panel.evaluate("document.querySelector('#composer').requestSubmit()")
        panel.wait_for_function("n=>document.querySelectorAll('.message.assistant').length===n", arg=answers, polling=100)

    ask("¿Qué ves en esta página?", 1)
    order = panel.evaluate("[...document.querySelectorAll('#messages > *')].map(n=>n.className)")
    assert order.index("message user") < order.index("page-capture") < order.index("message assistant"), order
    pixel = """async src=>{const i=new Image();i.src=src;await i.decode();const c=document.createElement('canvas');
      c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);
      return {width:i.width,rgb:[...x.getImageData(i.width/2,i.height-5,1,1).data].slice(0,3)};}"""
    green = lambda rgb: abs(rgb[0])<12 and abs(rgb[1]-128)<12 and abs(rgb[2])<12
    thumb = panel.evaluate(pixel, panel.locator(".page-capture img").get_attribute("src"))
    sent = panel.evaluate(pixel, worker.evaluate("self.sent[0].at(-1).content[1].image_url.url"))
    assert thumb["width"] == 480 and green(thumb["rgb"]), thumb
    assert sent["width"] == 1280 and green(sent["rgb"]), sent
    panel.get_by_text("Estoy viendo: Aviso").wait_for()
    assert "data:image" not in worker.evaluate("async()=>JSON.stringify((await chrome.storage.local.get('agentLog')).agentLog)")
    if len(sys.argv) > 1:
        panel.bring_to_front()
        panel.screenshot(path=sys.argv[1])

    # The second turn must not send saved thumbnails as chat messages.
    ask("¿Y ahora?", 2)
    assert panel.locator(".page-capture").count() == 2
    assert worker.evaluate("self.sent.flat().every(m=>['system','user','assistant','tool'].includes(m.role))")
    panel.reload()
    panel.locator(".page-capture").nth(1).wait_for()
    print("PASS capture")
    ctx.close()
