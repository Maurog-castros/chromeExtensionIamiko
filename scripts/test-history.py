from goal_fixture import mock_goals
from playwright.sync_api import sync_playwright
from pathlib import Path
import tempfile
root=str(Path.cwd())
with sync_playwright() as p, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
 def launch():
  c=p.chromium.launch_persistent_context(d,channel="chromium",headless=True,args=["--disable-extensions-except="+root,"--load-extension="+root])
  w=(c.service_workers or [c.wait_for_event("serviceworker")])[0]
  a=c.pages[0]
  a.set_default_timeout(3000)
  a.set_viewport_size(dict(width=380,height=650))
  a.on('pageerror',lambda e:print(e))
  return c,w,a,w.url.split('/background')[0]+'/sidepanel/sidepanel.html'
 c,w,a,url=launch()
 w.evaluate("""async ()=>{await chrome.storage.local.set({conversation:{messages:[{role:'user',content:'Inventario Odoo 20'},{role:'assistant',content:'Aurora'}]},settings:{token:'fake',baseUrl:'https://example.test',model:'test'}})
 self.fetch=async(u,o)=>{self.last=JSON.parse(o.body).messages.slice(1);return new Response('data: '+JSON.stringify({choices:[{delta:{content:'Listo'}}]})+'\\n\\ndata: [DONE]\\n\\n')}}""")
 mock_goals(w,"chat")
 a.goto(url)
 a.get_by_text('Aurora').wait_for()
 def send(msg):
  a.fill('#prompt',msg)
  a.press('#prompt','Enter')
  a.wait_for_selector('#send:enabled', state="attached")
 a.click('#newChat')
 send('Resumen de estado del proyecto')
 assert len(w.evaluate('self.last'))==1
 a.click('#history')
 a.screenshot(path=str(Path(d)/'sessions-check.png'))
 a.click('#findChat')
 a.fill('#search','aurora')
 assert a.locator('.chat').count()==1
 a.click('.more')
 a.get_by_text('Fijar',exact=True).click()
 a.click('.more')
 a.get_by_text('Renombrar').click()
 a.fill('#chatName','Inventario')
 a.click('#confirmEdit')
 a.get_by_text('Inventario',exact=True).click()
 send('Continuar')
 assert [m['content'] for m in w.evaluate('self.last')]==['Inventario Odoo 20','Aurora','Continuar']
 a.wait_for_function("async()=>Object.values(await chrome.storage.local.get(null)).some(c=>c.messages?.length===4)")
 c.close()
 c,w,a,url=launch()
 a.goto(url)
 a.get_by_text('Continuar').wait_for()
 a.click('#history')
 a.get_by_text('Fijados').wait_for()
 a.set_viewport_size(dict(width=300,height=500))
 assert a.evaluate("document.querySelector('#drawer').scrollWidth<=document.querySelector('#drawer').clientWidth")
 a.locator('.more').last.click()
 a.get_by_text('Eliminar',exact=True).click()
 a.click('#confirmEdit')
 a.wait_for_function("document.querySelectorAll('.chat').length===1")
 print('PASS')
 c.close()
