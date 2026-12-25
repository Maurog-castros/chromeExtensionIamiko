# Chrome Web Store Listing — IAmiko Browser Agent

> Last Updated: 2026-12-18

## Store Listing

**Extension Name**: IAmiko Browser Agent

**Short Description**: Chatea con IAmiko para investigar páginas y realizar tareas asistidas con tu aprobación.

**Detailed Description**

IAmiko Browser Agent te acompaña mientras navegas para comprender páginas, investigar información y completar tareas. Puedes conversar desde un panel lateral que permanece abierto junto a la web. Una sola aprobación permite navegar, hacer clic, rellenar campos y desplazar la página en todos los mensajes del mismo chat y pestaña, incluso si cambia el sitio. El permiso se guarda en la sesión de Chrome y se puede revocar desde el engranaje.

**Category**: Productivity

**Single Purpose**: Permitir que el usuario converse con IAmiko para investigar y ejecutar tareas aprobadas en páginas web.

**Primary Language**: Spanish

## Graphics & Assets

| Asset | Dimensions | Status |
|---|---:|---|
| Store Icon | 128×128 PNG | ⬜ Not created |
| Screenshot 1 | 1280×800 | ⬜ Not created |
| Screenshot 2 | 1280×800 | ⬜ Not created |

## Permissions Justification

| Permission | Type | Justification |
|---|---|---|
| sidePanel | permissions | Mantiene el chat visible junto a la página durante tareas de varios pasos. |
| storage | permissions | Guarda localmente configuración, token e historial reciente. |
| unlimitedStorage | permissions | Guarda las miniaturas de las páginas junto a cada chat sin agotar la cuota local. |
| tabs | permissions | Identifica la pestaña activa y muestra su título y URL como contexto. |
| scripting | permissions | Inserta el controlador local que lee y opera la página solo después de conceder acceso. |
| https://ia.iamiko.cl/* | host_permissions | Envía solicitudes de chat al gateway IAmiko. |
| `<all_urls>` | host_permissions | Permite inspeccionar y ejecutar únicamente las acciones que el usuario solicita y aprueba en páginas web. |

## Privacy & Data Use

**Does the extension collect user data?** Yes. Los mensajes, URL activa, una captura de la pestaña visible cuando la solicitud trata de la página, contenido solicitado y resultados de herramientas se transmiten a IAmiko para realizar la tarea. El token se guarda localmente. Los datos no se venden ni se usan para crédito.

## Privacy Policy

**Privacy Policy URL**: [REQUIRED BEFORE PUBLISHING]

## Distribution

**Visibility**: Unlisted during beta

## Developer Info

**Publisher Name**: IAmiko

**Contact Email**: [REQUIRED BEFORE PUBLISHING]

**Support URL**: https://github.com/Maurog-castros/chromeExtensionIamiko/issues

## Version History

| Version | Date | Changes | Status |
|---|---|---|---|
| 0.2.5 | 2026-12-19 | Puntero visual, recarga de la búsqueda y verificación del borrado en Gmail. | Local |
| 0.2.4 | 2026-12-18 | Resumen al finalizar y protección contra borrados repetidos. | GitHub |
| 0.2.3 | 2026-12-18 | Una pestaña por tarea y lectura de casillas ARIA. | GitHub |
| 0.2.2 | 2026-12-18 | Aprobación por chat y pestaña con revocación desde configuración. | GitHub |
| 0.2.1 | 2026-12-18 | Versión activa visible en Configurar acceso. | GitHub |
| 0.2.0 | 2026-12-18 | Recuperación del agente y actualización local desde GitHub Releases. | GitHub |
| 0.1.0 | 2026-12-11 | MVP de chat, lectura de páginas y acciones con aprobación. | Draft |

## Known Issues / Limitations

- No opera en páginas internas de Chrome ni en Chrome Web Store.
- Los activos gráficos y la URL pública de privacidad están pendientes antes de publicar.
