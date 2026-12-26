// Lectura de partidas de chess.com y consulta al motor local.
import {captureTab} from "./capture.js";

// Cuenta del usuario en chess.com.
const USERNAME = "maurocastros";

const NAMES = {p:"peón", n:"caballo", b:"alfil", r:"torre", q:"dama", k:"rey"};
const COLORS = {w:"blancas", b:"negras"};
const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";
const FEN = /^([1-8pnbrqkPNBRQK]+\/){7}[1-8pnbrqkPNBRQK]+ [wb] (-|K?Q?k?q?) (-|[a-h][36]) \d{1,3} \d{1,4}$/;

export const isChessUrl = url => /^https:\/\/(www\.)?chess\.com\//.test(url || "");

// Runs inside the page (MAIN world), so it must not use anything from this module.
export function readChess() {
  const board = document.querySelector("wc-chess-board");
  if (!board) return null;
  const game = board.game;
  const ask = name => { try { return game[name]() ?? null; } catch { return null; } };
  const text = (root, selector) => root?.querySelector(selector)?.textContent.trim() || null;
  const player = side => {
    const root = document.querySelector(".board-layout-" + side);
    return {
      name: text(root, '[data-test-element="user-tagline-username"]'),
      rating: text(root, '[class*="cc-user-rating"]')?.replace(/\D/g, "") || null,
      clock: text(root, ".clock-time-monospace"),
    };
  };
  const list = document.querySelector("wc-simple-move-list, wc-move-list, .move-list");
  const nodes = [...(list?.querySelectorAll(".node.main-line-ply") || [])];
  const san = node => {
    // Pieces can be drawn as an icon whose letter only exists in data-figurine.
    const figure = node.querySelector("[data-figurine]")?.dataset.figurine || "";
    const move = node.textContent.trim().split(/\s+/)[0] || "";
    // A promotion keeps its icon at the end: e8= + Q
    return move.endsWith("=") ? move + figure : figure + move;
  };
  const isSelected = node => node.matches(".selected") || !!node.querySelector(".selected");
  return {
    path: location.pathname,
    pieces: [...board.querySelectorAll(".piece")].map(piece => {
      const code = [...piece.classList].find(name => /^[wb][pnbrqk]$/.test(name));
      const square = [...piece.classList].find(name => /^square-[1-8][1-8]$/.test(name));
      return code && square ? [code, square.slice(7)] : null;
    }).filter(Boolean),
    flipped: board.classList.contains("flipped"),
    moves: nodes.map(san),
    selected: nodes.findIndex(isSelected),
    top: player("top"),
    bottom: player("bottom"),
    game: game ? {
      fen: ask("getFEN"), over: ask("isGameOver"), result: ask("getResult"), variant: ask("getVariant"),
      playingAs: ask("getPlayingAs"), mode: ask("getMode")?.name || null, moves: ask("getHistorySANs"),
      headers: Object.fromEntries(Object.entries(ask("getHeaders") || {}).map(([k, v]) => [k, String(v)])),
    } : null,
  };
}

export function placement(pieces) {
  const board = Array.from({length: 8}, () => Array(8).fill(""));
  for (const [code, square] of pieces) {
    board[8 - Number(square[1])][Number(square[0]) - 1] = code[0] === "w" ? code[1].toUpperCase() : code[1];
  }
  return board.map(row => row.map(piece => piece || "1").join("").replace(/1+/g, gap => gap.length)).join("/");
}

function squares(fen) {
  const result = {};
  fen.split(" ")[0].split("/").forEach((row, index) => {
    let file = 0;
    for (const char of row) {
      if (/\d/.test(char)) file += Number(char);
      else result["abcdefgh"[file++] + (8 - index)] = char;
    }
  });
  return result;
}

export function validFen(fen) {
  if (typeof fen !== "string" || !FEN.test(fen)) return false;
  const rows = fen.split(" ")[0].split("/");
  const width = row => [...row].reduce((sum, char) => sum + (Number(char) || 1), 0);
  return rows.every(row => width(row) === 8) && !/p/i.test(rows[0] + rows[7]) &&
    ["K", "k"].every(king => rows.join("").split(king).length === 2);
}

// Without the page API only the pieces are certain. The turn comes from the selected move.
function fenFromDom(raw, pieces) {
  let turn = null;
  if (pieces === START) turn = "w";
  else if (raw.selected >= 0) turn = raw.selected % 2 ? "w" : "b";
  if (!turn) return null;
  const at = squares(pieces);
  const right = (king, rook, flag) => at[king] === (flag < "a" ? "K" : "k") && at[rook] === (flag < "a" ? "R" : "r") ? flag : "";
  const castling = right("e1","h1","K") + right("e1","a1","Q") + right("e8","h8","k") + right("e8","a8","q");
  return `${pieces} ${turn} ${castling || "-"} - 0 ${Math.floor((raw.selected + 1) / 2) + 1}`;
}

function gameStatus(raw) {
  if (/^\/play\/computer/.test(raw.path)) return "contra bot";
  if (/^\/analysis/.test(raw.path)) return "análisis";
  if (raw.game?.over === true && raw.game.result && raw.game.result !== "*") return "terminada";
  return "en curso";
}

export function interpret(raw) {
  if (!raw || !raw.pieces?.length) return {ok:false, error:"No se encontró un tablero con piezas en esta página."};
  const status = gameStatus(raw);
  const variant = raw.game?.variant;
  if (variant && variant !== "chess") return {ok:false, error:`La variante ${variant} no está soportada.`};
  const drawn = placement(raw.pieces);
  const fromPage = validFen(raw.game?.fen);
  if (fromPage && raw.game.fen.split(" ")[0] !== drawn) {
    return {ok:false, moving:true, error:"Las piezas visibles no coinciden con la posición de la página. Espera a que termine el movimiento e intenta de nuevo."};
  }
  const guess = fromPage ? null : fenFromDom(raw, drawn);
  const fen = fromPage ? raw.game.fen : validFen(guess) ? guess : null;
  const headers = raw.game?.headers || {};
  // "Opponent" and "Player" are placeholders shown while the names load.
  const known = value => value && !/^(\?+|null|White|Black|Opponent|Player)$/.test(value) ? value : null;
  const side = (name, elo, dom) => ({name:known(headers[name]) || known(dom.name), rating:known(headers[elo]) || dom.rating, clock:dom.clock});
  const [white, black] = raw.flipped ? [raw.top, raw.bottom] : [raw.bottom, raw.top];
  const moves = raw.game?.moves?.length ? raw.game.moves : raw.moves;
  const turn = fen ? fen.split(" ")[1] : null;
  return {
    ok:true, status, fen, over:raw.game?.over === true,
    fenSource: fen ? (fromPage ? "página" : "piezas visibles; enroque y captura al paso son estimados") : null,
    turn: COLORS[turn] || null,
    position: squares(drawn),
    players: {blancas:side("White", "WhiteElo", white), negras:side("Black", "BlackElo", black)},
    you: raw.game?.playingAs === 1 ? "blancas" : raw.game?.playingAs === 2 ? "negras" : null,
    result: raw.game?.result && raw.game.result !== "*" ? raw.game.result : null,
    moves,
  };
}

export function describeMove(fen, uci) {
  const at = squares(fen);
  const from = uci.slice(0, 2), to = uci.slice(2, 4), piece = at[from];
  if (!piece) return uci;
  const kind = piece.toLowerCase();
  if (kind === "k" && from[0] === "e" && /[gc]/.test(to[0])) return to[0] === "g" ? "enroque corto (O-O)" : "enroque largo (O-O-O)";
  const captured = at[to] ? ` captura ${NAMES[at[to].toLowerCase()]}` : kind === "p" && from[0] !== to[0] ? " captura al paso" : "";
  return `${NAMES[kind]} ${from}-${to}${captured}${uci[4] ? `, corona ${NAMES[uci[4]]}` : ""}`;
}

// UCI scores are relative to the side to move. They are always reported for White.
export function formatScore(line, fen) {
  const sign = fen.split(" ")[1] === "w" ? 1 : -1;
  if (Number.isInteger(line.mate)) {
    const winner = line.mate * sign > 0 ? "blancas" : "negras";
    return `mate en ${Math.abs(line.mate)} para ${winner}`;
  }
  const value = line.cp * sign / 100;
  return (value > 0 ? "+" : "") + value.toFixed(2);
}

async function askEngine(fen) {
  let reply;
  try { reply = await chrome.runtime.sendNativeMessage("cl.iamiko.activity", {type:"chess-engine", fen, movetime:1500, lines:3}); }
  catch (error) { return {error:"No se pudo abrir el componente local: " + error.message}; }
  if (reply?.error) return {error:reply.error};
  if (!Array.isArray(reply?.lines)) return {error:"El componente local no incluye el motor. Ejecuta python scripts/activity-host.py --install."};
  return {
    name:reply.name, depth:reply.depth,
    lines:reply.lines.map(line => ({move:describeMove(fen, line.pv[0]), uci:line.pv[0], evaluation:formatScore(line, fen), continuation:line.pv.slice(1, 8).join(" ")})),
  };
}

// One fact per line: the goal reviewer cites these lines as evidence.
export function summarize(data) {
  const player = p => [p.name || "desconocido", p.rating && `(${p.rating})`, p.clock && `reloj ${p.clock}`].filter(Boolean).join(" ");
  const lines = [
    `Partida ${data.status}${data.result ? `, resultado ${data.result}` : ""}`,
    `Blancas: ${player(data.players.blancas)}`, `Negras: ${player(data.players.negras)}`,
    data.you && `Tú juegas con ${data.you}`,
    `Turno: ${data.turn || "no se pudo determinar"}`,
    data.fen ? `FEN: ${data.fen} (${data.fenSource})` : "FEN: no se pudo determinar",
    data.moves.length && `Jugadas: ${data.moves.map((move, i) => i % 2 ? move : `${i / 2 + 1}. ${move}`).join(" ")}`,
  ];
  if (data.engine?.error) lines.push(`Motor no disponible: ${data.engine.error}`);
  else if (data.engine?.lines.length) {
    lines.push(`Motor ${data.engine.name}, profundidad ${data.engine.depth}. Evaluación desde el lado blanco`);
    data.engine.lines.forEach((line, i) => lines.push(`Opción ${i + 1}: ${line.move} [${line.uci}], evaluación ${line.evaluation}, sigue ${line.continuation || "sin continuación"}`));
  } else if (data.engine) lines.push("Motor: no hay jugadas legales en esta posición (mate o ahogado)");
  return lines.filter(Boolean).join("\n");
}

export async function readPosition(tabId, signal) {
  let data;
  // Pieces and position briefly disagree while a move is animated.
  for (let attempt = 0; attempt < 5; attempt++) {
    const [frame] = await chrome.scripting.executeScript({target:{tabId}, world:"MAIN", func:readChess});
    signal?.throwIfAborted();
    data = interpret(frame?.result);
    if (!data.moving) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  return data;
}

export async function analyzeChess(tab, signal) {
  if (!isChessUrl(tab.url)) return {ok:false, error:"La pestaña no está en chess.com."};
  const data = await readPosition(tab.id, signal);
  if (!data.ok) return data;
  data.engine = data.fen ? await askEngine(data.fen) : {error:"falta saber a quién le toca jugar."};
  signal?.throwIfAborted();
  return {...data, url:tab.url, summary:summarize(data)};
}

// Asistente de partida: miniatura en el chat, color y turno del usuario y mejor jugada de Stockfish.
export function playerColor(data) {
  return data.you || Object.keys(data.players).find(color => data.players[color].name?.toLowerCase() === USERNAME) || null;
}

export async function chessAutoAssist(tab, signal, showCapture, position) {
  if (!isChessUrl(tab.url)) return {ok:false, error:"La pestaña no está en chess.com. Abre una partida primero."};
  let view;
  // La posición se lee del tablero, así que un fallo de captura no impide el análisis.
  try { view = await captureTab(tab); }
  catch (error) { view = {error:error.message}; }
  signal?.throwIfAborted();
  showCapture(view);

  const data = position || await readPosition(tab.id, signal);
  if (!data.ok) return {ok:false, error:data.error};
  const mine = Object.keys(data.players).find(color => data.players[color].name?.toLowerCase() === USERNAME) || null;
  const myColor = data.you || mine;
  const isMyTurn = myColor && data.turn ? data.turn === myColor : null;
  // Sin color conocido, por ejemplo en el tablero de análisis, se evalúa a quien mueve.
  if (data.fen && isMyTurn !== false) data.engine = await askEngine(data.fen);
  signal?.throwIfAborted();

  const bestMove = data.engine?.lines?.[0] || null;
  const message = bestMove ? `Mejor jugada propuesta: ${bestMove.move} [${bestMove.uci}], evaluación ${bestMove.evaluation}.`
    : isMyTurn === false ? "Mueve tu rival. Vuelve a consultar cuando sea tu turno."
    : data.engine?.error ? "No hay jugada propuesta porque el motor no está disponible."
    : data.engine ? "No hay jugadas legales en esta posición."
    : "No se pudo determinar el turno.";
  return {
    ...data, you:myColor, url:tab.url, username:USERNAME, isMyUsername:!!mine, myColor, isMyTurn, bestMove, message,
    summary:`${summarize({...data, you:myColor})}\n${message}`,
  };
}
