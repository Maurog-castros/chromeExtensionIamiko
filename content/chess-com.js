// Módulo para detectar y analizar partidas de ajedrez en chess.com

export function isChessCom() {
  return location.hostname === "www.chess.com" || location.hostname === "chess.com";
}

export function detectChessGame() {
  if (!isChessCom()) return null;
  
  // Detectar si estamos en una partida en vivo
  const liveGame = document.querySelector('[data-testid="live-board"], .board, cg-board');
  if (!liveGame) return null;
  
  // Extraer el estado del tablero
  const boardState = extractBoardState();
  if (!boardState) return null;
  
  // Extraer información de la partida
  const gameInfo = extractGameInfo();
  
  // Extraer historial de movimientos
  const moves = extractMoveHistory();
  
  return {
    boardState,
    gameInfo,
    moves,
    isLive: !!liveGame
  };
}

function extractBoardState() {
  // Chess.com usa diferentes estructuras según el modo
  // Intentar múltiples selectores
  
  // Método 1: Buscar piezas en el tablero
  const squares = document.querySelectorAll('.piece, [data-piece]');
  if (squares.length > 0) {
    return extractFromPieces(squares);
  }
  
  // Método 2: Buscar en el componente de tablero
  const board = document.querySelector('cg-board');
  if (board) {
    return extractFromChessground(board);
  }
  
  // Método 3: Buscar en el FEN visible
  const fenElement = document.querySelector('[data-fen], .fen-display');
  if (fenElement) {
    const fen = fenElement.textContent || fenElement.dataset.fen;
    if (fen) {
      return { fen: fen.trim() };
    }
  }
  
  return null;
}

function extractFromPieces(squares) {
  const position = {};
  
  squares.forEach(square => {
    const squareEl = square.closest('.square') || square.parentElement;
    if (!squareEl) return;
    
    const squareName = squareEl.dataset?.square || squareEl.getAttribute('data-square');
    const piece = square.dataset?.piece || square.getAttribute('data-piece');
    
    if (squareName && piece) {
      position[squareName] = piece;
    }
  });
  
  return { position, squares: Object.keys(position).length };
}

function extractFromChessground(board) {
  // Chessground usa squares con clases específicas
  const pieces = board.querySelectorAll('piece');
  const position = {};
  
  pieces.forEach(piece => {
    const square = piece.getAttribute('square');
    const pieceType = piece.getAttribute('class')?.match(/piece\s+([a-z]+)/)?.[1];
    
    if (square && pieceType) {
      position[square] = pieceType;
    }
  });
  
  return { position, squares: Object.keys(position).length };
}

function extractGameInfo() {
  const info = {};
  
  // Extraer nombres de jugadores
  const playerElements = document.querySelectorAll('[data-testid="player-name"], .player-name');
  if (playerElements.length >= 2) {
    info.white = playerElements[0]?.textContent?.trim();
    info.black = playerElements[1]?.textContent?.trim();
  }
  
  // Extraer elo/rating
  const ratingElements = document.querySelectorAll('[data-testid="player-rating"], .player-rating');
  if (ratingElements.length >= 2) {
    info.whiteRating = ratingElements[0]?.textContent?.trim();
    info.blackRating = ratingElements[1]?.textContent?.trim();
  }
  
  // Extraer tiempo restante
  const clockElements = document.querySelectorAll('[data-testid="clock"], .clock-component');
  if (clockElements.length > 0) {
    info.clock = Array.from(clockElements).map(el => el.textContent?.trim());
  }
  
  // Extraer turno actual
  const turnIndicator = document.querySelector('[data-testid="turn-indicator"], .turn-indicator');
  if (turnIndicator) {
    info.turn = turnIndicator.textContent?.trim();
  }
  
  return info;
}

function extractMoveHistory() {
  const moves = [];
  
  // Chess.com muestra los movimientos en una lista
  const moveList = document.querySelector('[data-testid="move-list"], .move-list, .moves');
  if (!moveList) return moves;
  
  // Buscar todos los elementos de movimiento
  const moveElements = moveList.querySelectorAll('[data-move], .move, .node');
  
  moveElements.forEach((el, index) => {
    const move = el.textContent?.trim() || el.dataset?.move;
    if (move) {
      moves.push({
        number: Math.floor(index / 2) + 1,
        move: move
      });
    }
  });
  
  return moves;
}

export function analyzePosition(gameData) {
  if (!gameData) return null;
  
  const { boardState, gameInfo, moves } = gameData;
  
  // Generar análisis básico
  const analysis = {
    position: boardState,
    info: gameInfo,
    moveCount: moves.length,
    lastMove: moves[moves.length - 1],
    recommendations: []
  };
  
  // Generar recomendaciones basadas en el estado
  if (boardState.fen) {
    analysis.recommendations.push({
      type: 'fen',
      value: boardState.fen,
      message: 'Posición actual en notación FEN'
    });
  }
  
  if (boardState.position) {
    analysis.recommendations.push({
      type: 'position',
      value: boardState.position,
      message: `Tablero con ${boardState.squares} piezas visibles`
    });
  }
  
  return analysis;
}

// Función para formatear el estado del juego para el agente
export function formatChessContext(gameData) {
  if (!gameData) return null;
  
  const { boardState, gameInfo, moves } = gameData;
  
  let context = "=== PARTIDA DE AJEDREZ EN CHES.COM ===\n\n";
  
  if (gameInfo.white || gameInfo.black) {
    context += "JUGADORES:\n";
    if (gameInfo.white) context += `Blancas: ${gameInfo.white}${gameInfo.whiteRating ? ` (${gameInfo.whiteRating})` : ''}\n`;
    if (gameInfo.black) context += `Negras: ${gameInfo.black}${gameInfo.blackRating ? ` (${gameInfo.blackRating})` : ''}\n`;
    context += "\n";
  }
  
  if (gameInfo.clock) {
    context += `TIEMPO: ${gameInfo.clock.join(' | ')}\n\n`;
  }
  
  if (boardState.fen) {
    context += `POSICIÓN (FEN): ${boardState.fen}\n\n`;
  }
  
  if (moves.length > 0) {
    context += `HISTORIAL DE MOVIMIENTOS (${moves.length} movimientos):\n`;
    moves.forEach((move, index) => {
      if (index % 2 === 0) {
        context += `${Math.floor(index / 2) + 1}. ${move.move}`;
      } else {
        context += ` ${move.move}\n`;
      }
    });
    if (moves.length % 2 !== 0) context += "\n";
    context += "\n";
  }
  
  context += "=== FIN DEL CONTEXTO ===";
  
  return context;
}