# IAmiko Browser Agent

Extensión Chrome Manifest V3 para conversar con `ia.iamiko.cl` y ejecutar tareas asistidas en la pestaña activa desde un panel lateral.

## Estado del MVP

- Chat con respuesta en streaming.
- Contexto estructurado de la página activa (URL, título, texto y controles interactivos).
- Herramientas para investigar, desplazarse, navegar, hacer clic y rellenar formularios.
- Confirmación humana obligatoria antes de toda acción que modifica la página.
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

Las herramientas de lectura pueden ejecutarse automáticamente. Una sola aprobación permite navegar, hacer clic, rellenar campos y desplazar la página durante la solicitud actual en esa pestaña, incluso si cambia el sitio. La extensión no opera en páginas internas de Chrome (`chrome://`), en Chrome Web Store ni en otras páginas protegidas.
