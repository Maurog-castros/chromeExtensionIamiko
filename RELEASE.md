## IAmiko Browser Agent 0.8.2

El asistente de ajedrez ya no ofrece hacer la jugada, porque no puede mover piezas. Propone la mejor y tú la haces en el tablero.

## IAmiko Browser Agent 0.8.1

Si el modelo responde sobre una partida de chess.com sin leer el tablero, el reintento usa analyze_chess. Antes podía elegir la lectura de página, que no ve las piezas, y la respuesta se descartaba.

## IAmiko Browser Agent 0.8.0

Nuevo asistente para tus partidas de chess.com, chess_auto_assist. Muestra una miniatura de la partida en el chat, reconoce tu cuenta, tu color y tu turno, y propone la mejor jugada de Stockfish local. Pide aprobación una vez por chat y pestaña. La jugada la haces tú en el tablero.

## IAmiko Browser Agent 0.7.0

Al preguntar por la página, el chat muestra una miniatura de la pestaña que estás viendo antes de explicar lo que ve y qué puede hacer. El modelo recibe la misma captura, que incluye todo lo visible en la pestaña. Las conversaciones generales no envían capturas y, si el modelo no acepta imágenes, responde leyendo la página. Las miniaturas se guardan con el chat mediante el permiso unlimitedStorage.

Si el modelo responde sin leer la página y falta evidencia, el reintento le exige usar una herramienta.

## IAmiko Browser Agent 0.6.1

El planificador usa los mensajes anteriores del chat. Avisar de la jugada del rival ya no se trata como una modificación pendiente y el análisis de ajedrez se muestra aunque quede un objetivo sin verificar.

## IAmiko Browser Agent 0.6.0

Análisis de ajedrez con Stockfish local. Entrega posición, motor y captura en cualquier estado: análisis, partidas terminadas, contra bots y en curso.

## IAmiko Browser Agent 0.3.2

El flujo de tableros busca repositorios en una pestaña separada, completa Detalles y verifica lo guardado. El chat detecta lecturas repetidas sin cambios.

## IAmiko Browser Agent 0.2.10

Sin límite fijo de rondas. El registro incluye la solicitud original y los nombres de los controles pulsados. Actualiza el componente local con python scripts/activity-host.py --install.

## IAmiko Browser Agent 0.2.9

Al alcanzar 24 rondas tras una acción, el agente revisa la página antes de resumir. El panel descarta los resúmenes que contienen llamadas internas.

## IAmiko Browser Agent 0.2.8

El cuadrado detiene la respuesta y los pasos pendientes, incluso durante una aprobación. El modelo se muestra centrado y Enviar aparece al escribir.

## IAmiko Browser Agent 0.2.7

Registro diario automático en Windows mediante el componente local de mensajería nativa.

## IAmiko Browser Agent 0.2.6

Registro local descargable, distinción de controles de Gmail y verificación del traslado mediante avisos de la página.

## IAmiko Browser Agent 0.2.5

El panel muestra un puntero sobre los controles donde el agente hace clic o escribe. Las búsquedas de Gmail comprueban si cambia el número de conversaciones visibles después de borrar y la navegación a la URL actual recarga la página. Si el agente intenta repetir un borrado sin confirmación, la tarea termina con un aviso inmediato. El tiempo de espera del panel es de 120 segundos.

## IAmiko Browser Agent 0.2.4

Las tareas disponen de 24 rondas y un resumen final sin herramientas. El panel muestra avisos nuevos de la página después de un clic. Se bloquean intentos repetidos de pulsar controles identificados como borrado dentro de una misma solicitud. La navegación espera la carga de la página.
