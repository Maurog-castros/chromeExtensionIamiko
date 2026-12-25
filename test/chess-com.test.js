// Prueba para la funcionalidad de ajedrez en chess.com

import { detectChessGame, analyzePosition, formatChessContext } from '../content/chess-com.js';

// Simular un entorno de chess.com
function testChessDetection() {
  console.log('=== PRUEBA DE DETECCIÓN DE AJEDREZ ===\n');
  
  // Verificar que la función de detección existe
  if (typeof detectChessGame !== 'function') {
    console.error('❌ detectChessGame no está definida');
    return;
  }
  
  console.log('✓ detectChessGame está disponible');
  
  // Verificar que analyzePosition existe
  if (typeof analyzePosition !== 'function') {
    console.error('❌ analyzePosition no está definida');
    return;
  }
  
  console.log('✓ analyzePosition está disponible');
  
  // Verificar que formatChessContext existe
  if (typeof formatChessContext !== 'function') {
    console.error('❌ formatChessContext no está definida');
    return;
  }
  
  console.log('✓ formatChessContext está disponible');
  
  // Probar con datos simulados
  const mockGameData = {
    boardState: {
      fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      position: {
        'e1': 'king',
        'e8': 'king',
        'd1': 'queen',
        'd8': 'queen'
      },
      squares: 4
    },
    gameInfo: {
      white: 'Player1',
      black: 'Player2',
      whiteRating: '1500',
      blackRating: '1550',
      clock: ['10:00', '10:00'],
      turn: 'White to move'
    },
    moves: [
      { number: 1, move: 'e4' },
      { number: 1, move: 'e5' },
      { number: 2, move: 'Nf3' },
      { number: 2, move: 'Nc6' }
    ],
    isLive: true
  };
  
  console.log('\n--- Datos simulados ---');
  console.log('FEN:', mockGameData.boardState.fen);
  console.log('Jugadores:', mockGameData.gameInfo.white, 'vs', mockGameData.gameInfo.black);
  console.log('Movimientos:', mockGameData.moves.length);
  
  // Probar análisis
  const analysis = analyzePosition(mockGameData);
  console.log('\n--- Análisis ---');
  console.log('Recomendaciones:', analysis.recommendations.length);
  
  // Probar formateo
  const context = formatChessContext(mockGameData);
  console.log('\n--- Contexto formateado ---');
  console.log(context);
  
  console.log('\n=== PRUEBA COMPLETADA ===');
}

// Ejecutar si se importa directamente
if (typeof window !== 'undefined') {
  testChessDetection();
}

export { testChessDetection };