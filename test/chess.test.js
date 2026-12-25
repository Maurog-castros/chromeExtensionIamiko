import test from "node:test";
import assert from "node:assert/strict";
import {describeMove,formatScore,interpret,placement,summarize,validFen} from "../background/chess.js";
import {applyProof,observe} from "../background/goals.js";

const RUY = "r1bqk2r/1pppbppp/p1n2n2/4p3/B3P3/5N2/PPPP1PPP/RNBQ1RK1";
const pieces = fen => fen.split(" ")[0].split("/").flatMap((row, r) => {
  let file = 1;
  return [...row].flatMap(c => {
    if (/\d/.test(c)) { file += Number(c); return []; }
    return [[(c < "a" ? "w" : "b") + c.toLowerCase(), `${file++}${8 - r}`]];
  });
});
const nobody = {name:null, rating:null, clock:null};
const raw = (extra = {}) => ({path:"/analysis", pieces:pieces(RUY), flipped:false, moves:[], selected:-1, top:nobody, bottom:nobody,
  game:{fen:RUY + " w kq - 4 6", over:false, result:"*", variant:"chess", headers:{}, moves:["e4","e5"]}, ...extra});

test("coloca las piezas en su casilla y conserva el color", () => {
  assert.equal(placement(pieces(RUY)), RUY);
  const data = interpret(raw());
  assert.equal(data.position.g1, "K");
  assert.equal(data.position.e8, "k");
  assert.equal(data.turn, "blancas");
});
test("sin la API usa la jugada seleccionada para el turno", () => {
  const data = interpret(raw({game:null, selected:9, moves:Array(10).fill("x")}));
  assert.equal(data.fen, RUY + " w kq - 0 6");
  assert.match(data.fenSource, /estimados/);
  assert.equal(interpret(raw({game:null, selected:8})).turn, "negras");
});
test("sin turno conocido no inventa un FEN", () => {
  const data = interpret(raw({game:null}));
  assert.equal(data.ok, true);
  assert.equal(data.fen, null);
  assert.equal(data.turn, null);
});
test("detecta piezas que aún no coinciden con la posición", () => {
  const data = interpret(raw({pieces:pieces(RUY).slice(1)}));
  assert.equal(data.ok, false);
  assert.equal(data.moving, true);
});
test("un tablero vacío es un error", () => {
  assert.equal(interpret(raw({pieces:[]})).ok, false);
  assert.equal(interpret(null).ok, false);
});
test("entrega la posición en cualquier estado", () => {
  for (const path of ["/game/live/1", "/game/daily/1", "/play/online", "/game/1", "/analysis", "/play/computer"]) {
    const data = interpret(raw({path}));
    assert.equal(data.ok, true, `Debe funcionar en ${path}`);
    assert.equal(data.fen !== undefined, true, `Debe tener FEN en ${path}`);
    assert.equal(data.position !== undefined, true, `Debe tener posición en ${path}`);
  }
  assert.equal(interpret(raw({path:"/play/computer"})).status, "contra bot");
  assert.equal(interpret(raw({path:"/analysis"})).status, "análisis");
  assert.equal(interpret(raw({path:"/game/live/1", game:{...raw().game, over:true, result:"1-0"}})).status, "terminada");
  assert.equal(interpret(raw({path:"/game/live/1"})).status, "en curso");
});
test("el jugador de arriba es blancas solo con el tablero girado", () => {
  const top = {...nobody, name:"Ana"}, bottom = {...nobody, name:"Luis"};
  assert.equal(interpret(raw({top, bottom})).players.blancas.name, "Luis");
  assert.equal(interpret(raw({top, bottom, flipped:true})).players.blancas.name, "Ana");
});
test("rechaza FEN inválidos o con órdenes añadidas", () => {
  assert.equal(validFen(RUY + " w kq - 4 6"), true);
  for (const bad of [RUY + " w kq - 4 6\nquit", RUY + " x kq - 4 6", "8/8/8/8/8/8/8/8 w - - 0 1", "9/8/8/8/8/8/8/Kk6 w - - 0 1", null])
    assert.equal(validFen(bad), false);
});
test("describe jugadas y evalúa siempre desde el lado blanco", () => {
  const fen = RUY + " w kq - 4 6";
  assert.equal(describeMove(fen, "a4c6"), "alfil a4-c6 captura caballo");
  assert.equal(describeMove(RUY + " b kq - 4 6", "e8g8"), "enroque corto (O-O)");
  assert.equal(formatScore({cp:34}, "x w"), "+0.34");
  assert.equal(formatScore({cp:34}, "x b"), "-0.34");
  assert.equal(formatScore({mate:2}, "x b"), "mate en 2 para negras");
  assert.equal(formatScore({mate:-2}, "x b"), "mate en 2 para blancas");
});
test("el resumen del análisis sirve como evidencia de lectura", () => {
  const data = interpret(raw());
  data.engine = {name:"Stockfish", depth:14, lines:[{move:"torre f1-e1", uci:"f1e1", evaluation:"+0.34", continuation:"b7b5"}]};
  const run = {goals:[{kind:"read"}, {kind:"read"}]};
  observe(run, "analyze_chess", {ok:true}, {ok:true, url:"https://www.chess.com/analysis", text:summarize(data)});
  applyProof(run, {checks:[{index:0, id:1, complete:true, quote:"torre f1-e1"}, {index:1, id:1, complete:true, quote:"dama h5"}]});
  assert.deepEqual(run.goals.map(g => g.done), [true, false]);
});
test("contra un bot usa los nombres visibles cuando la cabecera trae null", () => {
  // Values read from chess.com/play/computer on 2026-12-25.
  const headers = {White:"null", Black:"Grook", BlackElo:"300", WhiteElo:"null"};
  const data = interpret(raw({path:"/play/computer", top:{...nobody, name:"Grook", rating:"300"}, bottom:{...nobody, name:"Guest"},
    game:{...raw().game, playingAs:1, headers}}));
  assert.deepEqual(data.players.blancas, {name:"Guest", rating:null, clock:null});
  assert.deepEqual(data.players.negras, {name:"Grook", rating:"300", clock:null});
  assert.equal(data.you, "blancas");
});
