# IAmiko Browser Agent

Extensión Chrome Manifest V3 para conversar con `ia.iamiko.cl` y ejecutar tareas asistidas en la pestaña activa desde un panel lateral.

## Estado del MVP

- Chat con respuesta en streaming.
- Contexto estructurado de la página activa (URL, título, texto y controles interactivos).
- Herramientas para investigar, desplazarse, navegar, hacer clic y rellenar formularios.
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

## Seguridad

La primera herramienta de cada tarea fija la pestaña de destino. Si cambias de pestaña, la tarea continúa en la original. Al cerrar la pestaña original la tarea se detiene. Las herramientas de lectura pueden ejecutarse automáticamente. Una sola aprobación permite navegar, hacer clic, rellenar campos y desplazar la página en todos los mensajes del mismo chat y pestaña, incluso si cambia el sitio. El permiso se guarda en la sesión de Chrome y se puede revocar desde el engranaje. La extensión no opera en páginas internas de Chrome (`chrome://`), en Chrome Web Store ni en otras páginas protegidas.

## Control de espera y pruebas de rendimiento

La extensión conserva su bucle de herramientas y las aprobaciones por pestaña. Usa una adaptación local de idleWatchdog de DeepSeek Harness 9e7a095561 (packages/util/timeout, licencia en shared/LICENSE.deepseek). El proveedor sigue siendo IAmiko Chat Completions.

Cada solicitud permite hasta 24 rondas de herramientas. Al agotar las rondas se solicita un resumen sin herramientas. Si el modelo no puede resumir, el panel advierte que el resultado está pendiente de verificación.

Tras un clic se muestran avisos nuevos de regiones accesibles de la página. Para controles reconocidos por su nombre como borrado, la extensión espera hasta dos segundos y bloquea un segundo clic de borrado en la misma solicitud. La detección depende de la etiqueta del control. Un aviso genérico no garantiza que se haya completado la acción. Pruebas en una bandeja ficticia con python scripts/test-rounds.py.

Un evento [DONE] o finish_reason de cierre termina la lectura sin esperar el cierre HTTP. Tras 25 segundos de inactividad se corta la petición. Si el agente deja de informar al panel durante 45 segundos, el panel recupera el envío. El tiempo de aprobación queda excluido. Una acción ya iniciada puede haber tenido efecto. Comprueba la página antes de repetirla.

Con Playwright para Python y Chromium instalados, ejecuta python scripts/test-inbox-approval.py, python scripts/test-stream.py, python scripts/test-approval.py y python scripts/test-history.py. Usan perfiles temporales y respuestas simuladas.

Con IAMIKO_TOKEN en el entorno, node scripts/benchmark-iamiko.mjs mide cinco consultas breves y python scripts/benchmark-browser.py mide tres lecturas de una bandeja ficticia de 50 filas. Ambos consumen la API real. El segundo acepta IAMIKO_EXTENSION_ROOT para comparar otra versión local sin cargar el perfil personal de Chrome.

Para distribuir la extensión incluye solamente manifest.json, background, content, shared y sidepanel. Nunca empaquetes el directorio de trabajo completo ni archivos .env.

## Actualizaciones desde GitHub Releases en Windows

Chrome instalado desde la Web Store usa el canal de Google. Para desarrollo en Windows, clona https://github.com/Maurog-castros/chromeExtensionIamiko.git en una carpeta dedicada y carga esa carpeta en chrome://extensions con el modo desarrollador activado. Si ya estaba cargada, pulsa Recargar una vez tras instalar la versión 0.2.0. Mantén la misma ruta para conservar el identificador de la extensión.

Con Git y PowerShell 7 instalados, ejecuta desde el clon:

```powershell
pwsh -NoProfile -File scripts/install-updater.ps1
```

La tarea de Windows «IAmiko Browser - GitHub Releases» consulta cada hora el último release estable del repositorio. Solo avanza main por fast-forward al commit de la etiqueta publicada si hay un ZIP de la versión y el árbol está limpio. No actualiza instalaciones extraídas directamente del ZIP. El registro local se guarda en %LOCALAPPDATA%\IAmikoBrowserUpdater\latest.log. La tarea usa una copia del script de actualización. Para cambiar esa copia vuelve a ejecutar el instalador.

Cada cinco minutos la extensión de desarrollo compara su versión con la del manifiesto local. Se recarga cuando el panel lateral está cerrado. Si un sitio estaba abierto durante la actualización, recarga la pestaña antes de usar las herramientas. Para suspender las descargas ejecuta:

```powershell
Disable-ScheduledTask -TaskName 'IAmiko Browser - GitHub Releases'
```

Para publicar, actualiza las versiones de manifest.json y package.json, documenta los cambios en RELEASE.md, integra los cambios en main y sube la etiqueta vX.Y.Z correspondiente. GitHub Actions ejecuta las pruebas unitarias y publica el ZIP en Releases.
