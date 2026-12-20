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
    page.route("https://inbox.test/", lambda route: route.fulfill(content_type="text/html",body="""
      <body style="height:5000px"><input aria-label="Buscar">
      <button onclick="this.textContent='Buscado'">Buscar</button>
      <div role="checkbox" aria-label="Seleccionar" aria-checked="false"
        onclick="this.setAttribute('aria-checked','true')">Seleccionar</div></body>"""))
    page.goto("https://inbox.test/")
    worker.evaluate(r"""async () => {
      await chrome.storage.local.set({settings:{token:"fake",baseUrl:"https://example.test",model:"test"}});
      const steps=[
        [["inspect_page",{}]],
        [["fill",{elementId:"iamiko-1",value:"GitHub"}],["click",{elementId:"iamiko-2"}]],
        [["inspect_page",{}]],
        [["scroll",{direction:"down"}]],
        [["inspect_page",{}]],
        [["click",{elementId:"iamiko-3"}]],
        [["scroll",{direction:"top"}],["inspect_page",{}]]
      ];
      let step=0;
      self.fetch = async (_,opts) => {
        if(step===3)await new Promise(resolve=>self.resumeTest=resolve);
        if(step===steps.length){
          const last=JSON.parse(JSON.parse(opts.body).messages.at(-1).content);
          if(!last.elements.some(el=>el.role==="checkbox" && el.checked==="true"))throw Error("Missing selection");
        }
        const delta=step<steps.length ? {tool_calls:steps[step++].map(([name,args],index)=>({
          index,id:crypto.randomUUID(),type:"function",function:{name,arguments:JSON.stringify(args)}
        }))}:{content:"Terminado"};
        return new Response('data: '+JSON.stringify({choices:[{delta}]})+'\n\ndata: [DONE]\n\n');
      };
    }""")
    panel=ctx.new_page()
    panel.set_default_timeout(5000)
    panel.goto(worker.url.split("/background")[0]+"/sidepanel/sidepanel.html")
    page.bring_to_front()
    panel.evaluate("""() => {
        window.prompts=0;
        chrome.runtime.onMessage.addListener(m=>{if(m.type==='APPROVAL_REQUIRED')window.prompts++});
    }""")
    mock_goals(worker,"read")
    panel.fill("#prompt","Busca y selecciona en la bandeja de prueba")
    panel.press("#prompt","Enter")
    panel.click(".approve")
    page.get_by_text("Buscado").wait_for(timeout=4000)
    assert page.locator("input").input_value()=="GitHub"
    worker.evaluate("""async()=>{while(!self.resumeTest)await new Promise(resolve=>setTimeout(resolve,20))}""")
    other=ctx.new_page()
    other.route("https://other.test/",lambda r:r.fulfill(content_type="text/html",body="<body style='height:5000px'>Otra</body>"))
    other.goto("https://other.test/")
    other.bring_to_front()
    worker.evaluate("self.resumeTest()")
    panel.wait_for_selector("#send:enabled, .approval-card", state="attached")
    print("Confirmaciones:",panel.evaluate("window.prompts"))
    assert panel.evaluate("window.prompts")==1
    panel.get_by_text("Terminado",exact=True).wait_for()
    assert page.locator("[role=checkbox]").get_attribute("aria-checked")=="true"
    assert other.evaluate("scrollY")==0
    ctx.close()
