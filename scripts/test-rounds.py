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
    page.route("https://inbox.test/",lambda route:route.fulfill(content_type="text/html",body="""
      <button data-tooltip="Borrar" onclick="window.count=(window.count||0)+1;setTimeout(()=>document.querySelector('div').textContent='Movido a Papelera',450)">X</button>
      <div role="alert">Aviso anterior</div>"""))
    page.goto("https://inbox.test/")
    panel=ctx.new_page()
    panel.set_default_timeout(9000)
    panel.goto(worker.url.split("/background")[0]+"/sidepanel/sidepanel.html")
    page.bring_to_front()
    for mode in ["long","repeat","limit","unexpected"]:
        panel.click("#newChat")
        page.reload()
        worker.evaluate(r"""async mode => {
          await chrome.storage.local.set({settings:{token:"fake",baseUrl:"https://example.test",model:"test"}});
          self.calls=0;
          self.fetch=async(_,opts)=>{
            const body=JSON.parse(opts.body);
            const i=++self.calls;
            const click=mode==="repeat" && (i===2||i===4);
            const tool={index:0,id:crypto.randomUUID(),type:"function",function:{
              name:click?"click":"inspect_page",arguments:click?'{"elementId":"iamiko-1"}':'{}'}};
            let delta={tool_calls:[tool]};
            if(mode==="long" && i===12)delta={content:"Completado"};
            if(!body.tools && mode!=="unexpected")delta={content:"Resumen sin herramientas"};
            return new Response('data: '+JSON.stringify({choices:[{delta}]})+'\n\ndata: [DONE]\n\n');
          };
        }""",mode)
        panel.fill("#prompt",mode)
        panel.press("#prompt","Enter")
        panel.wait_for_selector("#send:disabled")
        if mode=="repeat":
            panel.click(".approve")
        panel.wait_for_selector("#send:enabled")
        text=panel.locator("#messages").inner_text()
        print(mode,worker.evaluate("self.calls"),text[-110:])
        assert worker.evaluate("self.calls")==dict(long=12,repeat=5,limit=25,unexpected=25)[mode]
        if mode=="repeat":
            assert page.evaluate("window.count")==1
            assert "Movido a Papelera" in text and "Aviso anterior" not in text
            assert "Resumen sin herramientas" in text
        elif mode=="long": assert "Completado" in text
        elif mode=="limit": assert "Resumen sin herramientas" in text
        else: assert "No pude verificar" in text
        assert panel.locator(".approval-card").count()==0
    ctx.close()
