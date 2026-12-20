from goal_fixture import mock_goals
from playwright.sync_api import sync_playwright
from pathlib import Path
import os, tempfile

root = os.environ.get("IAMIKO_EXTENSION_ROOT", str(Path.cwd()))
with sync_playwright() as p, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
    ctx = p.chromium.launch_persistent_context(d, channel=os.environ.get("IAMIKO_BROWSER","chromium"), headless=True,
        ignore_default_args=["--disable-extensions"],args=["--enable-unsafe-extension-debugging"])
    ctx.browser.new_browser_cdp_session().send("Extensions.loadUnpacked",{"path":root})
    print(ctx.browser.version)
    worker = (ctx.service_workers or [ctx.wait_for_event("serviceworker")])[0]
    page = ctx.pages[0]
    page.route("https://local.test/",lambda r:r.fulfill(content_type="text/html",body="<button onclick='window.clicked=true'>Test</button>"))
    page.goto("https://local.test/")
    panel=ctx.new_page()
    panel.set_default_timeout(6000)
    worker.evaluate("""async()=>{await chrome.storage.local.set({settings:{token:'fake',model:'modelo-largo-para-verificar-espacio'}})}""")
    panel.goto(worker.url.split("/background")[0]+"/sidepanel/sidepanel.html")
    page.bring_to_front()
    for mode in ["stream","approval","click"]:
        worker.evaluate(r"""mode=>{
          self.calls=0;
          self.fetch=async(_,opts)=>{
            self.calls++;
            if(mode==='stream')return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>{self.stopped=true;reject(opts.signal.reason)}));
            const delta={tool_calls:[{index:0,id:crypto.randomUUID(),type:'function',function:{
              name:self.calls===1?'inspect_page':'click',arguments:'{"elementId":"iamiko-1"}'}}]};
            return new Response('data: '+JSON.stringify({choices:[{delta}]})+'\n\ndata: [DONE]\n\n');
          };
        }""",mode)
        mock_goals(worker,"write")
        panel.fill("#prompt",mode)
        panel.press("#prompt","Enter")
        panel.wait_for_selector("#stop")
        if mode=="stream":
            panel.wait_for_timeout(180)
            for width in [280,360,480]:
                panel.set_viewport_size({"width":width,"height":600})
                box=panel.locator(".model-label").bounding_box()
                assert box["x"]+box["width"]<panel.locator("#stop").bounding_box()["x"]
        else:
            panel.wait_for_selector(".approve")
            if mode=="click":
                panel.click(".approve")
                page.wait_for_selector("html > div")
        if mode=="click":
            # A background test tab can wait a second for Playwright stability checks.
            panel.locator("#stop").dispatch_event("click")
            assert page.locator("html > div").count()==1
        else:
            panel.click("#stop")
        panel.wait_for_timeout(550)
        assert not panel.locator(".approval-card").count()
        assert not page.evaluate("window.clicked")
        assert worker.evaluate("async()=>!Object.keys(await chrome.storage.session.get(null)).some(k=>k.startsWith('run:'))")
        if mode=="stream":assert worker.evaluate("self.stopped")
        assert worker.evaluate("self.calls")== (1 if mode=="stream" else 2)
        print(mode,"stopped")
    ctx.close()
