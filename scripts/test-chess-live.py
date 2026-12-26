"""Hold a whole chess chat with the real model, panel and Stockfish on a simulated bot game.

Needs IAMIKO_TOKEN and consumes the API. IAMIKO_EXTENSION_ROOT selects another build.
"""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from playwright.sync_api import sync_playwright
from tempfile import TemporaryDirectory
import json, os, re, sys, time

sys.stdout.reconfigure(encoding="utf8")
root = Path(__file__).resolve().parents[1]
extension = os.environ.get("IAMIKO_EXTENSION_ROOT", root)
engine = Path(os.environ.get("IAMIKO_ENGINE", root.parent / "Stockfish/src/stockfish.exe"))
token = os.environ["IAMIKO_TOKEN"]
spec = spec_from_file_location("host", root / "scripts/activity-host.py")
host = module_from_spec(spec)
spec.loader.exec_module(host)

E4 = ("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", ["e4"])
NF3 = ("rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2", ["e4", "e5", "Nf3"])
BC4 = ("r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3", ["e4", "e5", "Nf3", "Nc6", "Bc4"])
# Position on the board, message and whether a new recommendation is expected.
TURNS = [(E4, "ayudame en esta partida soy las negras abajo", True), (E4, "respuestas cortas", False),
    (NF3, "mi oponente movio caballo", True), (NF3, "mi oponente movio a caballo f3", True), (BC4, "solo dime la mejor jugada proxima sin tanta explicacion", True), (BC4, "y ahora?", True)]


def html(position):
    fen, moves = position
    pieces = []
    for row, line in enumerate(fen.split()[0].split("/")):
        file = 1
        for char in line:
            if char.isdigit():
                file += int(char)
            else:
                pieces.append(f'<div class="piece {"w" if char.isupper() else "b"}{char.lower()} square-{file}{8 - row}"></div>')
                file += 1
    values = dict(getFEN=fen, isGameOver=False, getResult="*", getVariant="chess", getPlayingAs=2,
        getMode=dict(name="playing"), getHistorySANs=moves, getHeaders=dict(White="Bot", Black="Alumno"))
    return f"""<!doctype html><meta charset="utf-8"><title>Play Chess vs Computer</title>
<wc-chess-board class="board flipped">{"".join(pieces)}</wc-chess-board>
<script>const values = {json.dumps(values)};
document.querySelector("wc-chess-board").game = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, () => v]));</script>"""


replies = {p[0]: host.analyze(engine, p[0], 1000) for p in (E4, NF3, BC4)}
failures = []
with sync_playwright() as p, TemporaryDirectory(ignore_cleanup_errors=True) as profile:
    ctx = p.chromium.launch_persistent_context(profile, channel="chromium", headless=True,
        args=[f"--disable-extensions-except={extension}", f"--load-extension={extension}"])
    worker = (ctx.service_workers or [ctx.wait_for_event("serviceworker")])[0]
    worker.evaluate("""async ([token, replies]) => {
      await chrome.storage.local.set({settings:{token, baseUrl:"https://ia.iamiko.cl/vscode/v1", model:"auto-vscode"}});
      self.fens = [];
      chrome.runtime.connectNative = () => { throw Error("test"); };
      chrome.runtime.sendNativeMessage = async (_, entry) => { self.fens.push(entry.fen); return replies[entry.fen]; };
    }""", [token, replies])
    board = {}
    ctx.route("https://www.chess.com/**", lambda route: route.fulfill(content_type="text/html", body=html(board["now"])))
    page, panel = ctx.pages[0], ctx.new_page()
    panel.goto(worker.url.split("/background")[0] + "/sidepanel/sidepanel.html")
    panel.evaluate("""() => { window.done = []; window.plans = []; chrome.runtime.onMessage.addListener(m => {
      if (m.source !== "IAMIKO_AGENT") return;
      if (m.type === "PLAN") window.plans.push(m.text);
      // chess_auto_assist asks once per chat. Any other approval is a failure.
      if (m.type === "APPROVAL_REQUIRED" && m.call?.function.name === "chess_auto_assist")
        return setTimeout(() => document.querySelector(".approval-card .approve").click(), 50);
      if (["DONE", "ERROR", "APPROVAL_REQUIRED"].includes(m.type)) window.done.push([m.type, m.message?.content || m.message || m.summary]);
    }); }""")
    for number, (position, text, recommend) in enumerate(TURNS, 1):
        board["now"] = position
        page.goto("https://www.chess.com/play/computer")
        page.bring_to_front()
        worker.evaluate("self.fens = []")
        panel.evaluate("""text => { window.done = []; window.plans = []; const box = document.querySelector("#prompt"); box.value = text;
          box.dispatchEvent(new Event("input", {bubbles:true})); document.querySelector("#send").click(); }""", text)
        start = time.time()
        while not (done := panel.evaluate("window.done")) and time.time() - start < 60:
            panel.wait_for_timeout(100)
        kind, answer = done[0] if done else ("TIMEOUT", "")
        problems = [] if kind == "DONE" else [kind]
        if "No pude verificar" in answer:
            problems.append("sin verificar")
        if re.search(r"¿[^?]*\b(hago|haga|juego yo|juegue|ejecuto|ejecute|muevo|mueva|quién)\b", answer, re.I):
            problems.append("ofrece mover piezas")
        if recommend:
            if position[0] not in worker.evaluate("self.fens"):
                problems.append("no leyó la posición actual")
            # Knight and pawn moves are both named by their destination square.
            if not any(line["pv"][0][2:4] in answer for line in replies[position[0]]["lines"]):
                problems.append("no recomienda una jugada del motor")
        failures += problems
        print(f"\n[{number}] {'FALLA ' + ', '.join(problems) if problems else 'OK'} · {time.time() - start:.1f} s · {text}")
        print("  plan:", " | ".join(panel.evaluate("window.plans"))[:220])
        print("  respuesta:", answer[:700].replace("\n", "\n    "))
        if kind != "DONE":
            break
print("\nMotor:", {p[1][-1]: [l["pv"][0] for l in replies[p[0]]["lines"]] for p in (E4, NF3, BC4)})
sys.exit(1 if failures else print("PASS chat real"))
