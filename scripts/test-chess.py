"""Exercise chess analysis with DOM captured from chess.com, the real extension and Stockfish."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from playwright.sync_api import sync_playwright
from tempfile import TemporaryDirectory
import base64, json, os, struct, subprocess, sys

root = Path(__file__).resolve().parents[1]
extension = os.environ.get("IAMIKO_EXTENSION_ROOT", root)
engine = Path(os.environ.get("IAMIKO_ENGINE", root.parent / "Stockfish/src/stockfish.exe"))
spec = spec_from_file_location("host", root / "scripts/activity-host.py")
host = module_from_spec(spec)
spec.loader.exec_module(host)
RUY = "r1bqk2r/1pppbppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 4 6"


def native(entry):
    """Send one framed message to the real host process, as Chrome does."""
    with TemporaryDirectory() as tmp:
        script = Path(tmp) / "activity.py"
        script.write_bytes((root / "scripts/activity-host.py").read_bytes())
        (Path(tmp) / "engine.txt").write_text(str(engine), "utf8")
        data = json.dumps(entry).encode()
        out = subprocess.run([sys.executable, "-I", "-u", str(script)], input=struct.pack("<I", len(data)) + data,
            capture_output=True, timeout=30, env={**os.environ, "LOCALAPPDATA": tmp}).stdout
        return json.loads(out[4:])


assert "f1e1" in [line["pv"][0] for line in native({"type": "chess-engine", "fen": RUY})["lines"]]
assert native({"type": "chess-engine", "fen": RUY + "\nquit"}) == {"error": "La posición no es válida."}
mate = host.analyze(engine, "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", 300)
assert mate["lines"][0] == {"mate": 1, "pv": ["a1a8"]}
assert host.analyze(engine, "R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1", 300)["lines"] == []
print("Motor y host: OK")

MOCK = r"""([kind, tool, rejectImage]) => {
  self.bodies = [];
  let round = 0;
  const sse = delta => new Response('data: ' + JSON.stringify({choices:[{delta}]}) + '\n\ndata: [DONE]\n\n');
  self.fetch = async (_, opts) => {
    const body = JSON.parse(opts.body);
    if (!body.tools) {
      const data = JSON.parse(body.messages[1].content);
      if (!data.evidence) return sse({content:JSON.stringify({goals:[{goal:"Recomendar la mejor jugada", kind}]})});
      const lines = data.evidence.flatMap(e => e.lines);
      const line = lines.find(l => l[1].startsWith("Opción 1")) || lines.find(l => l[1].startsWith("Captura"));
      return sse({content:JSON.stringify({refs:[line?.[0] || 0]})});
    }
    self.bodies.push(body.messages);
    const image = Array.isArray(body.messages.at(-1).content);
    if (image && rejectImage) return new Response("", {status:400});
    if (round++ === 0) return sse({tool_calls:[{index:0, id:"c1", type:"function", function:{name:tool, arguments:"{}"}}]});
    return sse({content:"Recomendación final"});
  };
}"""

with sync_playwright() as p, TemporaryDirectory(ignore_cleanup_errors=True) as profile:
    ctx = p.chromium.launch_persistent_context(profile, channel="chromium", headless=True,
        args=[f"--disable-extensions-except={extension}", f"--load-extension={extension}"])
    worker = (ctx.service_workers or [ctx.wait_for_event("serviceworker")])[0]
    page = ctx.pages[0]
    fixture = {"name": "analysis"}
    serve = lambda route: route.fulfill(content_type="text/html",
        body=(root / f"test/fixtures/chess-{fixture['name']}.html").read_text("utf8"))
    ctx.route("https://www.chess.com/**", serve)
    base = worker.url.split("/background")[0]
    worker.evaluate("""async () => {
      await chrome.storage.local.set({settings:{token:"fake", baseUrl:"https://example.test"}});
      self.engineCalls = [];
      chrome.runtime.sendNativeMessage = async (_, entry) => { self.engineCalls.push(entry); return self.engineReply; };
    }""")
    worker.evaluate("reply => { self.engineReply = reply; }", host.analyze(engine, RUY, 500))

    views, shown = [], []

    def ask(url, name, tool="analyze_chess", kind="read", reject=False, direct=False):
        fixture["name"] = name
        page.goto(url)
        if direct == "watch":
            page.evaluate("document.querySelector('wc-chess-board').game.getPlayingAs = () => 1")
        worker.evaluate(MOCK, [kind, tool, reject])
        panel = ctx.new_page()
        panel.goto(base + "/sidepanel/sidepanel.html")
        page.bring_to_front()
        panel.evaluate("""() => { window.done = null; chrome.runtime.onMessage.addListener(m => {
          if (m.source === "IAMIKO_AGENT" && m.type === "CAPTURE") (window.views ??= []).push(m.image);
          if (m.source === "IAMIKO_AGENT" && m.type === "APPROVAL_REQUIRED") setTimeout(() => document.querySelector(".approval-card .approve").click(), 50);
          if (m.source === "IAMIKO_AGENT" && ["DONE", "ERROR"].includes(m.type)) window.done = m.message.content || m.message;
        }); }""")
        panel.evaluate("""direct => { const box = document.querySelector("#prompt"); box.value = direct ? "/chess_auto_assist" : "¿Mejor jugada?";
          box.dispatchEvent(new Event("input", {bubbles:true})); document.querySelector("#send").click(); }""", direct)
        if direct == "watch":
            def wait_panel(condition):
                for _ in range(80):
                    if panel.evaluate(condition):
                        return
                    panel.wait_for_timeout(100)
                raise AssertionError((condition, panel.evaluate("window.done"), panel.locator("#statusText").text_content()))
            def change(suffix):
                page.evaluate("fen => { document.querySelector('wc-chess-board').game.getFEN = () => fen; }", RUY.split()[0]+" "+suffix)
            def count():
                return worker.evaluate("self.engineCalls.filter(e => e.type === 'chess-engine').length")
            wait_panel("window.views?.length === 1")
            panel.wait_for_timeout(1700)
            assert count() == 1
            change("b kq - 5 6")
            wait_panel("document.querySelector('#statusText').textContent.includes('rival')")
            assert count() == 1
            change("w kq - 6 7")
            wait_panel("document.querySelector('#statusText').textContent.includes('tu jugada') && window.views.length === 2")
            assert count() == 2
            page.evaluate("document.querySelector('wc-chess-board').game.isGameOver = () => true")
        for _ in range(100):
            answer = panel.evaluate("window.done")
            if answer:
                break
            panel.wait_for_timeout(100)
        views[:] = panel.evaluate("window.views || []")
        shown[:] = panel.locator(".page-capture img").evaluate_all("images => images.map(i => i.src)")
        panel.close()
        messages = worker.evaluate("self.bodies")
        if direct:
            return answer, None, messages
        result = next(json.loads(m["content"]) for m in messages[-1] if m["role"] == "tool")
        return answer, result, messages

    answer, result, _ = ask("https://www.chess.com/analysis", "analysis")
    assert answer == "Recomendación final", answer
    assert result["fen"] == RUY and result["turn"] == "blancas" and len(result["position"]) == 32, result
    assert result["engine"]["lines"][0]["move"], result
    assert worker.evaluate("self.engineCalls.at(-1).fen") == RUY
    print("Análisis: OK\n" + result["summary"])

    _, result, _ = ask("https://www.chess.com/game/live/100474888935", "finished")
    assert result["status"] == "terminada" and result["turn"] == "negras" and result["result"] == "1-0"
    assert result["players"]["blancas"] == {"name": "Hikaru", "rating": "3321", "clock": "2:28"}, result["players"]
    assert result["players"]["negras"] == {"name": "Snowflake", "rating": "2926", "clock": "1:29"}, result["players"]
    print("Partida terminada: OK")

    # A game in progress now delivers position, engine and capture.
    _, result, _ = ask("https://www.chess.com/game/live/1", "analysis")
    assert result["status"] == "en curso" and result["fen"] and len(result["position"]) == 32, result
    assert result["engine"]["lines"][0]["move"], result
    print("Partida en curso: OK")

    # A goal misread as a modification must not hide a finished analysis.
    answer, result, _ = ask("https://www.chess.com/game/live/1", "analysis", kind="write")
    assert result["ok"] and "Recomendación final" in answer and "No pude verificar" in answer, answer
    print("Objetivo mal clasificado: OK")

    answer, result, messages = ask("https://www.chess.com/analysis", "analysis", "screenshot")
    image = messages[-1][-1]["content"][1]["image_url"]["url"]
    assert answer == "Recomendación final" and result["ok"], (answer, result)
    assert image.startswith("data:image/jpeg;base64,") and len(image) > 2000 and "base64" not in json.dumps(result)
    if os.environ.get("IAMIKO_SAVE_CAPTURE"):
        Path(os.environ["IAMIKO_SAVE_CAPTURE"]).write_bytes(base64.b64decode(image.split(",")[1]))
    answer, _, messages = ask("https://www.chess.com/analysis", "analysis", "screenshot", reject=True)
    assert answer == "Recomendación final" and "no aceptó la captura" in messages[-1][-1]["content"]
    print("Captura: OK")

    # The assistant must work end to end: approval, new thumbnail, engine, evidence and image for the model.
    worker.evaluate("self.engineCalls = []")
    answer, result, messages = ask("https://www.chess.com/game/live/1", "analysis", "chess_auto_assist")
    assert answer == "Recomendación final", answer
    assert result["ok"] and result["bestMove"] == result["engine"]["lines"][0], result
    assert result["bestMove"]["uci"] in result["message"] and worker.evaluate("self.engineCalls.filter(e => e.type === 'chess-engine').length") == 1
    assert len(views) == 2 and shown[-2:] == views, "Falta la miniatura en el chat"
    sent = messages[-1][-1]["content"][1]["image_url"]["url"]
    assert sent.startswith("data:image/jpeg;base64,") and len(sent) > len(views[-1]), "El modelo no recibió la captura"
    print("Asistente: OK\n" + result["message"])

    _, result, _ = ask("https://www.chess.com/game/live/100474888935", "finished", "chess_auto_assist")
    assert result["ok"] and result["players"]["blancas"]["name"] == "Hikaru", result
    print("Asistente en partida terminada: OK")

    worker.evaluate("async () => { self.engineCalls=[]; await chrome.storage.local.remove('settings'); }")
    answer, _, messages = ask("https://www.chess.com/game/live/1", "analysis", direct=True)
    assert "Mejor jugada propuesta" in answer and not messages, answer
    assert len(views) == 1 and shown[-1:] == views
    assert worker.evaluate("self.engineCalls.filter(e => e.type === 'chess-engine').length") == 1
    print("/chess_auto_assist OK")

    worker.evaluate("self.engineCalls=[]")
    answer, _, messages = ask("https://www.chess.com/game/123", "analysis", direct="watch")
    assert "Partida terminada" in answer and not messages, answer
    print("Seguimiento de dos turnos: OK")
