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
    page.route("https://mail.google.com/**",lambda route:route.fulfill(content_type="text/html",
        headers={"Content-Security-Policy":"require-trusted-types-for 'script'"},body="""
      <meta charset="utf-8"><form role="search"><button type="button" aria-label="Borrar búsqueda">X</button></form>
      <div role="toolbar"><div role="button" data-tooltip="Borrar"
        onmousedown="window.down=event.buttons===1"
        onmouseup="if(window.down){window.count=(window.count||0)+1;document.querySelector('table').remove();
        setTimeout(()=>document.querySelector('[role=status]').textContent='Se movieron 2 conversaciones a la Papelera',400)}">X</div></div>
      <table><tr class="zA"><td role="checkbox" aria-checked="true">privado</td></tr>
      <tr class="zA x7"><td>privado</td></tr></table><div role="status"></div>"""))
    page.goto("https://mail.google.com/mail/u/0/#search/from:github.com+is:unread")
    panel=ctx.new_page()
    panel.goto(worker.url.split("/background")[0]+"/sidepanel/sidepanel.html")
    page.bring_to_front()
    worker.evaluate(r"""async()=>{
      await chrome.storage.local.set({settings:{token:"fake-secret",baseUrl:"https://example.test"}});
      const steps=["inspect_page","click","click","click"];
      self.fetch=async(_,opts)=>{
        const name=steps.shift();
        const args={elementId:steps.length===2?"iamiko-1":"iamiko-2"};
        const delta={tool_calls:[{index:0,id:crypto.randomUUID(),type:"function",function:{name,arguments:JSON.stringify(args)}}]};
        return new Response('data: '+JSON.stringify({choices:[{delta}]})+'\n\ndata: [DONE]\n\n');
      };
    }""")
    mock_goals(worker,"write")
    panel.set_default_timeout(10000)
    panel.fill("#prompt","Prueba de traslado")
    panel.press("#prompt","Enter")
    panel.click(".approve")
    panel.wait_for_selector("#send:enabled", state="attached")
    assert page.evaluate("window.count")==1, panel.locator("#messages").inner_text()
    if os.environ.get("IAMIKO_TEST_DISK_LOG")=="1":
        import json
        folder=Path(os.environ["LOCALAPPDATA"])/"IAmikoBrowser"/"logs"
        panel.wait_for_function("async()=> (await chrome.storage.local.get('agentLog')).agentLog.at(-1).event==='DONE'")
        run=worker.evaluate("async()=> (await chrome.storage.local.get('agentLog')).agentLog.at(-1).run")
        for attempt in range(50):
            rows=[json.loads(line) for f in folder.glob("activity-*.jsonl")
                  for line in f.read_text("utf8").splitlines() if run in line]
            if rows and rows[-1]["event"]=="DONE":
                break
            panel.wait_for_timeout(100)
        assert any(row.get("verified") for row in rows) and rows[-1]["event"]=="DONE"
        assert all(word not in str(rows) for word in ["privado","confidencial","fake-secret","github.com"])
        assert rows[0]["request"]=="Prueba de traslado"
        assert [r["control"] for r in rows if r["event"]=="TOOL_FINISHED" and r.get("control")]==["Borrar búsqueda","Borrar"]
        print("Automatic log:",len(rows))
    panel.click("#openSettings")
    with panel.expect_download() as download:
        panel.click("#exportLog")
    import json
    raw=download.value.path().read_text("utf8")
    assert all(word not in raw for word in ["privado","confidencial","fake-secret","github.com"])
    events=json.loads(raw)
    print([(e["event"],e.get("action"),e.get("before"),e.get("after"),e.get("verified")) for e in events if e.get("action")])
    assert any(e.get("verified") and e["before"]["selected"]==2 and e["after"]["rows"]==0 for e in events)
    assert any(e["event"]=="blocked" for e in events)
    ctx.close()
