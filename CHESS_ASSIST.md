# Asistente Automático de Ajedrez para chess.com

## Funcionalidad

La extensión IAmiko ahora incluye un asistente automático para partidas en chess.com que:

1. **Captura screenshot** de la partida actual
2. **Identifica el usuario** "maurocastros" y determina si juega con blancas o negras
3. **Detecta si es el turno** del usuario
4. **Analiza la posición** con el motor Stockfish local
5. **Propone la mejor jugada** basada en el análisis del motor
6. **Deja la jugada en tus manos**: el agente no mueve piezas

## Cómo usar

### Activación automática

Cuando estés jugando en chess.com con la extensión IAmiko abierta, simplemente:

1. Abre el sidepanel de la extensión
2. Escribe un prompt relacionado con tu partida, por ejemplo:
   - "¿Qué debo jugar?"
   - "Analiza mi posición"
   - "Dame una recomendación"

La extensión detectará automáticamente que estás en chess.com y ejecutará `chess_auto_assist`.

### Uso explícito

Para seguir una partida, escribe una sola vez en el chat:

```
/chess_auto_assist
```

Mantén abierto el panel. Cuando identifica tu color, el asistente espera al rival y propone una jugada por cada posición nueva de tu turno. Cambiar de pestaña pausa el seguimiento. Para finalizar, pulsa **Detener tarea**. El seguimiento también termina al cerrar el panel, cambiar de partida o finalizar la partida. En análisis o si no puede identificar tu color, ofrece una sola recomendación.

## Características

- **Reconocimiento de usuario**: Identifica automáticamente el username "maurocastros"
- **Detección de color**: Determina si juegas con blancas o negras
- **Detección de turno**: Identifica cuándo es tu turno de jugar
- **Análisis con Stockfish**: Usa el motor local para evaluar la posición
- **Propuesta de jugada**: Sugiere la mejor jugada con evaluación numérica
- **Interacción**: Propone la jugada y tú la haces en el tablero

## Requisitos

- Extension IAmiko instalada y activa
- Motor Stockfish local ejecutándose (ver `scripts/activity-host.py`)
- Cuenta de chess.com con username "maurocastros"
- Partida en curso o análisis en chess.com

## Flujo de trabajo

```
1. Usuario abre partida en chess.com
2. Usuario abre sidepanel de IAmiko
3. Usuario solicita análisis o recomendación
4. Extension captura screenshot de la partida
5. Extension identifica posición, turno y jugador
6. Motor Stockfish analiza la posición
7. Extension propone mejor jugada
8. Usuario hace la jugada en el tablero
```

## Notas técnicas

- La captura se muestra automáticamente en el chat. Si falla, el análisis continúa
- El motor se consulta en tu turno o cuando no se conoce tu color
- El agente no mueve piezas: el tablero no expone controles que pueda pulsar, así que la jugada la haces tú
- El análisis incluye evaluación numérica y variantes
- La mejor jugada se basa en el análisis de Stockfish
- El usuario puede aprobar o rechazar el uso del asistente
