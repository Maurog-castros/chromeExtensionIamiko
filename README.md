# IAmiko Browser Agent

Extensión Chrome Manifest V3 para conversar con `ia.iamiko.cl` y ejecutar tareas asistidas en la pestaña activa desde un panel lateral.

## Estado del MVP

- Envía con Enter o con Enviar al escribir. Shift+Enter agrega una línea. El cuadrado Detener tarea cancela la respuesta y los pasos pendientes del chat. Las acciones ya enviadas pueden completarse.
- Contexto estructurado de la página activa (URL, título, texto y controles interactivos).
- Miniatura de la pestaña visible en el chat al preguntar por la página.
- Herramientas para investigar, desplazarse, navegar, hacer clic y rellenar formularios.
- Un indicador visual muestra durante un instante el control que recibe un clic o texto.
- Una confirmación inicial por chat y pestaña para las acciones que modifican la página.
- Historial y configuración guardados localmente en Chrome.

## Ejecutar en Chrome

1. Abre `chrome://extensions`.
2. Activa **Modo de desarrollador**.
3. Presiona **Cargar descomprimida** y selecciona esta carpeta.
4. Presiona el icono de IAmiko para abrir el panel lateral.
5. En **Configurar acceso**, ingresa tu `IAMIKO_TOKEN`.

El token se guarda en `chrome.storage.local` del perfil de Chrome. No se incluye en el repositorio.

## Desarrollo

```powershell
npm test
npm run check
```

La API predeterminada es `https://ia.iamiko.cl/vscode/v1` y utiliza el modelo `auto-vscode`. Ambos valores se pueden cambiar desde la configuración avanzada del panel.

## Captura de la página visible

Al enviar una solicitud que necesita el navegador, el panel muestra una miniatura de la pestaña que estás viendo, con su título. El modelo recibe la misma captura, de hasta 1280 píxeles de ancho, y luego explica lo que ve y qué puede hacer. El planificador decide si la solicitud trata de la página. En una conversación general la captura se descarta sin mostrarla ni enviarla.

La captura se toma al enviar el mensaje, antes de planificar, y fija la pestaña de la tarea. Si cambias de pestaña mientras se toma o la página no se puede capturar, el chat lo avisa y el agente continúa con la lectura de texto. Lo mismo ocurre si el modelo no acepta imágenes. Tras una acción que modifica la página, la captura deja de enviarse porque ya no la representa.

Las miniaturas se guardan con el chat en Chrome y se borran al eliminarlo. No se incluyen en el registro de actividad. El permiso unlimitedStorage evita que llenen los 10 MB del historial. La captura incluye todo lo visible en la pestaña, también datos privados.

La lógica está en [background/capture.js](background/capture.js). Prueba el flujo con python scripts/test-capture.py.

## Completar tableros de Mi Kanban

En el panel escribe el comando en un solo mensaje. Usa Shift+Enter para separar las líneas.

```text
/tableros usuarioGitHub Completa las descripciones y los enlaces de todos los tableros.
Proyecto web = nombre-del-repo
Mi semana = -
```

El agente consulta los tableros activos de kanban.maurocastro.cl. Para cada título sin equivalencia busca un repositorio del mismo nombre en otra pestaña de GitHub. El signo menos indica que no corresponde buscar repositorio. El agente conserva los campos existentes y señala las URL en conflicto. Una línea con el formato `Título := Texto revisado` reemplaza explícitamente esa descripción solo en la ejecución actual. El propietario y las equivalencias quedan en el perfil para solicitudes posteriores como «Completa la descripción y el enlace de GitHub de todos los tableros». El panel solicita autorización para cada recorrido de este tipo.

Usa sesiones abiertas de Mi Kanban y GitHub. IAmiko recibe el contexto de la solicitud y hasta 700 caracteres del README visible o la descripción del repositorio al redactar un texto faltante. El registro local incluye el nombre del tablero y su estado. La verificación compara los dos campos en Detalles tras recargar. Ante un bloqueo, el tablero queda pendiente sin repetir el guardado. La comprobación de persistencia no certifica la exactitud editorial del texto generado.

## Análisis de ajedrez en Chess.com

`analyze_chess` lee las piezas, el FEN, el turno, los jugadores y las jugadas de chess.com y evalúa la posición con Stockfish en tu equipo. Es de solo lectura y no requiere aprobación.

`chess_auto_assist` ayuda en tu propia partida: muestra una miniatura nueva, reconoce tu cuenta, tu color y tu turno, y propone la mejor jugada de Stockfish. Pide aprobación una vez por chat y pestaña. Detalles en [CHESS_ASSIST.md](CHESS_ASSIST.md).

Funcionan en el tablero de análisis, en partidas terminadas, contra bots y en partidas en curso. Entrega la posición, el motor y la captura en cualquier estado.

La lectura se hace en [background/chess.js](background/chess.js). Usa la posición que publica el tablero de la página y la compara con las piezas visibles. Si chess.com deja de publicarla, reconstruye el FEN con las piezas y la jugada seleccionada, y avisa que el enroque y la captura al paso son estimados. Si no puede saber el turno, no consulta el motor.

### Instalar el motor en Windows

Requiere el código de Stockfish en una carpeta vecina llamada `Stockfish`, Visual Studio Build Tools con C++ y un procesador con AVX2 y BMI2.

```powershell
python scripts/build-stockfish.py
python scripts/activity-host.py --install
```

El primer comando compila `src/stockfish.exe` e indica qué archivo de red falta y de dónde descargarlo. El segundo registra el motor en el componente local. Para usar otro ejecutable agrega su ruta después de `--install`. Recarga la extensión al terminar.

Prueba el flujo con `python scripts/test-chess.py`. Usa DOM capturado de chess.com, Stockfish real y respuestas de IA simuladas.

## Seguridad

En el chat general, la pestaña visible al enviar el mensaje queda fijada como destino. Si no es una página web, la fija la primera herramienta. Si cambias de pestaña, la tarea continúa en la original. Al cerrar la pestaña original la tarea se detiene. Las herramientas de lectura pueden ejecutarse automáticamente. Una sola aprobación permite navegar, hacer clic, rellenar campos y desplazar la página en todos los mensajes del mismo chat y pestaña, incluso si cambia el sitio. El permiso se guarda en la sesión de Chrome y se puede revocar desde el engranaje. La extensión no opera en páginas internas de Chrome (`chrome://`), en Chrome Web Store ni en otras páginas protegidas.

## Control de espera y pruebas de rendimiento

La extensión conserva su bucle de herramientas y las aprobaciones por pestaña. Usa una adaptación local de idleWatchdog de DeepSeek Harness 9e7a095561 (packages/util/timeout, licencia en shared/LICENSE.deepseek). El proveedor sigue siendo IAmiko Chat Completions.

El agente sigue sin límite de rondas hasta recibir una respuesta final, una detención o un bloqueo. Conserva las tres últimas lecturas completas del turno y reduce las anteriores a su estado y recuentos de Gmail.

Tras un clic se muestran avisos nuevos de regiones accesibles de la página. Para controles reconocidos por su nombre como borrado, la extensión espera hasta cuatro segundos y bloquea un segundo clic de borrado en la misma solicitud. En búsquedas de Gmail también compara las conversaciones visibles antes y después del clic. Solo marca el traslado como verificado si aparece un aviso nuevo de traslado a Papelera. Una variación del recuento por sí sola no lo confirma. Navegar a la URL actual recarga la pestaña para obtener un estado nuevo. La detección del borrado depende de la etiqueta del control. Un aviso genérico no garantiza que se haya completado la acción. Pruebas en una bandeja ficticia con python scripts/test-rounds.py.

Un evento [DONE] o finish_reason de cierre termina la lectura sin esperar el cierre HTTP. Tras 25 segundos de inactividad se corta la petición. Si el agente deja de informar al panel durante 120 segundos, el panel recupera el envío. El tiempo de aprobación queda excluido. Un segundo clic de borrado bloqueado termina inmediatamente con un mensaje local, sin esperar otra respuesta del modelo. Una acción ya iniciada puede haber tenido efecto. Comprueba la página antes de repetirla.

Con Playwright para Python y Chromium instalados, ejecuta python scripts/test-inbox-approval.py, python scripts/test-stream.py, python scripts/test-approval.py y python scripts/test-history.py. Usan perfiles temporales y respuestas simuladas.

Con IAMIKO_TOKEN en el entorno, node scripts/benchmark-iamiko.mjs mide cinco consultas breves y python scripts/benchmark-browser.py mide tres lecturas de una bandeja ficticia de 50 filas. Ambos consumen la API real. El segundo acepta IAMIKO_EXTENSION_ROOT para comparar otra versión local sin cargar el perfil personal de Chrome.

Para distribuir la extensión incluye solamente manifest.json, background, content, shared y sidepanel. Nunca empaquetes el directorio de trabajo completo ni archivos .env.

Con IAMIKO_TOKEN en el entorno, python scripts/test-chess-live.py mantiene un chat de cinco turnos sobre una partida simulada contra un bot, con el modelo y Stockfish reales. Consume la API.

## Actualizaciones desde GitHub Releases en Windows

Chrome instalado desde la Web Store usa el canal de Google. Para desarrollo en Windows, clona https://github.com/Maurog-castros/chromeExtensionIamiko.git en una carpeta dedicada y carga esa carpeta en chrome://extensions con el modo desarrollador activado. Si ya estaba cargada, pulsa Recargar una vez tras instalar la versión 0.2.0. Mantén la misma ruta para conservar el identificador de la extensión.

Con Git y Python instalados, ejecuta desde el clon y recarga la extensión:

```powershell
python scripts/activity-host.py --install
```

Cada vez que se abre el panel lateral, la extensión consulta el último release estable. Si hay una versión nueva pregunta si quieres actualizar. «Ahora no» descarta el aviso hasta la próxima apertura. No hay tareas programadas ni consultas en segundo plano.

Al aceptar, el componente local avanza main por fast-forward al commit de la etiqueta publicada y la extensión se recarga. Requiere un ZIP de la versión en el release, la rama main y ningún cambio sin confirmar en archivos versionados. Si algo lo impide, el aviso indica el motivo. Si la carpeta ya contiene otra versión, por ejemplo tras un git pull, el panel ofrece recargar. No actualiza instalaciones extraídas directamente del ZIP. Si un sitio estaba abierto durante la actualización, recarga la pestaña antes de usar las herramientas.

Prueba el flujo con python scripts/test-host-update.py y python scripts/test-update.py.

Para publicar, actualiza las versiones de manifest.json y package.json, documenta los cambios en RELEASE.md, integra los cambios en main y sube la etiqueta vX.Y.Z correspondiente. GitHub Actions ejecuta las pruebas unitarias y publica el ZIP en Releases.

## Copia con puente Desktop

Si Chrome carga iamiko-desktop/out/chrome-agent, esa carpeta es una copia separada y no recibe los commits de este repositorio. Para sincronizarla en cada versión, instala los hooks una vez por clon:

```powershell
python scripts/sync-desktop.py --install-hook
```

Tras cada commit o merge en main que cambie la versión de manifest.json, el hook fusiona los archivos confirmados con la copia, conserva sus parches propios (puente Desktop, recarga automática y permiso alarms) y reinstala el componente local si cambió. Para sincronizar sin cambiar de versión, ejecuta python scripts/sync-desktop.py.

Antes de escribir guarda un ZIP de la copia en output. Si un archivo tiene conflictos, no modifica nada e indica cuál. El commit sincronizado queda en .iamiko-sync dentro de la copia. Si falta ese archivo, indica el commit de origen con --base. Con el panel cerrado, la extensión se recarga sola en unos cinco minutos cuando cambia la versión. Con el panel abierto, usa Recargar en chrome://extensions.

Prueba el flujo con python scripts/test-sync-desktop.py.

## Diagnóstico local

En Configurar acceso, Descargar registro de actividad guarda iamiko-log.json con los últimos 500 eventos del chat de la extensión. Cada turno tiene un identificador, versión, hora, pasos, herramientas y resultados técnicos. En Gmail se registra la zona del control, la acción, los recuentos de filas y selección y la confirmación del traslado. El registro incluye la solicitud original en texto plano y el nombre accesible de cada control pulsado (hasta 180 caracteres). Ambos pueden contener datos privados. No se registran por separado los valores rellenados ni el contenido completo de la página. Las herramientas invocadas directamente por el puente Desktop no pasan por este registro.

Ejecuta python scripts/test-gmail.py para comprobar el clic y la exportación en una página simulada. Para probar la copia con puente, define IAMIKO_EXTENSION_ROOT con la ruta completa de out/chrome-agent de Desktop.

### Registro automático en Windows

Ejecuta `python scripts/activity-host.py --install` desde el clon y recarga la extensión. Repite la instalación al cambiar de ruta o actualizar el componente Python. El instalador registra cl.iamiko.activity en HKCU para Chrome y Chromium y autoriza los identificadores de este clon y de la copia vecina iamiko-desktop/out/chrome-agent. El permiso nativeMessaging permite escribir los eventos del chat mediante el componente local, incluso con Desktop cerrado.

Los archivos diarios `%LOCALAPPDATA%\IAmikoBrowser\logs\activity-AAAA-MM-DD.jsonl` conservan los eventos nuevos sin borrado automático. Si falla el componente, queda la copia de Chrome de hasta 500 eventos y la configuración indica el fallo. No se reenvían eventos anteriores. Para probar la escritura antes de descargar, ejecuta scripts/test-gmail.py con IAMIKO_TEST_DISK_LOG=1.
