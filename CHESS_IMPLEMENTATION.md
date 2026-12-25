# Implementación: Análisis de Ajedrez en Chess.com

## Resumen

Se ha implementado la funcionalidad para que la extensión IAmiko pueda entender partidas de ajedrez de chess.com y recomendar mejores jugadas.

## Archivos modificados

### 1. `content/content-script.js`
- Agregada la herramienta `analyze_chess` al enrutador de herramientas
- Implementadas las funciones:
  - `analyzeChessPosition()`: Función principal que detecta y extrae información de la partida
  - `extractChessBoard()`: Extrae el estado del tablero (piezas y FEN)
  - `extractChessGameInfo()`: Extrae información de jugadores, ratings y tiempo
  - `extractChessMoves()`: Extrae el historial de movimientos

### 2. `shared/protocol.js`
- Agregada la definición de la herramienta `analyze_chess` en `TOOL_DEFINITIONS`
- Actualizada la función `summarizeToolCall()` para incluir la nueva herramienta

### 3. `background/service-worker.js`
- Actualizado el `SYSTEM_PROMPT` para incluir instrucciones sobre el análisis de ajedrez
- El agente ahora sabe cómo usar la herramienta `analyze_chess` y qué hacer con la información

### 4. `sidepanel/sidepanel.js`
- Actualizada la función `toolLabel()` para mostrar "análisis de ajedrez" cuando se usa la herramienta

### 5. `content/chess-com.js` (nuevo)
- Módulo independiente con funciones de detección y análisis de ajedrez
- Incluye:
  - `isChessCom()`: Verifica si estamos en chess.com
  - `detectChessGame()`: Detecta partidas activas
  - `analyzePosition()`: Genera análisis básico de la posición
  - `formatChessContext()`: Formatea el contexto para el agente

### 6. `test/chess-com.test.js` (nuevo)
- Archivo de prueba para verificar la funcionalidad

### 7. `README.md`
- Documentación agregada sobre la nueva funcionalidad de ajedrez

## Funcionalidades implementadas

### Detección de partidas
- Detecta automáticamente cuando estás en chess.com
- Identifica partidas activas en el tablero
- Extrae información del tablero usando múltiples métodos de detección

### Información extraída
- **Tablero**: Posición de todas las piezas en el tablero
- **FEN**: Notación FEN de la posición (si está disponible)
- **Jugadores**: Nombres y ratings de ambos jugadores
- **Tiempo**: Relojes con tiempo restante
- **Turno**: Indicador de quién debe mover
- **Movimientos**: Historial completo de movimientos en notación algebraica

### Análisis del agente
El agente puede ahora:
- Recomendar mejores jugadas basándose en la posición
- Explicar la estrategia de la partida
- Analizar errores o jugadas débiles
- Sugerir aperturas o finales apropiados
- Evaluar la posición material y posicional

## Uso

1. Abre una partida en chess.com
2. Abre el panel lateral de IAmiko
3. Pregunta sobre la partida:
   - "¿Cuál es la mejor jugada aquí?"
   - "Analiza mi posición"
   - "¿Qué estrategia debo seguir?"
   - "Explícame los errores de esta partida"

## Características técnicas

- **Sin aprobación requerida**: La herramienta `analyze_chess` es de solo lectura
- **Detección múltiple**: Usa varios selectores para compatibilidad con diferentes vistas de chess.com
- **Extracción robusta**: Intenta múltiples métodos para extraer la información del tablero
- **Compatible con Chessground**: Soporta el componente de tablero de chess.com

## Próximos pasos sugeridos

1. **Mejorar la detección del FEN**: Agregar más selectores específicos para chess.com
2. **Integración con motores de ajedrez**: Considerar integrar Stockfish.js para análisis más profundos
3. **Análisis de apertura**: Identificar la apertura y sugerir teoría
4. **Estadísticas**: Agregar estadísticas de la partida (precisión, errores, etc.)
5. **Soporte para más sitios**: Extender a lichess.org u otros sitios de ajedrez

## Notas de implementación

- La extracción del tablero depende de la estructura HTML de chess.com, que puede cambiar
- Se usan múltiples selectores como fallback para mayor robustez
- El FEN se busca en múltiples ubicaciones ya que chess.com puede mostrarlo de diferentes formas
- Los movimientos se filtran usando una expresión regular para validar notación algebraica

## Verificación

Para verificar que la implementación funciona:

1. Carga la extensión en Chrome (chrome://extensions)
2. Abre una partida en chess.com
3. Abre el panel lateral de IAmiko
4. Pregunta: "Analiza esta partida de ajedrez"
5. El agente debería usar `analyze_chess` y proporcionar análisis basado en la posición

## Compatibilidad

- Chrome 116+
- Manifest V3
- chess.com (partidas en vivo y análisis)
