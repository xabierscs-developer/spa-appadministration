# DESIGN.md — decisiones y guías aplicadas

## Arquitectura

| Capa | Decisión |
| --- | --- |
| Lenguaje | TypeScript estricto (`strict`, `noUnused*`). Sin `any` (regla ESLint). |
| Cliente de API | Generado con OpenAPI Generator (`typescript-fetch`) desde `app-hub/platform/openapi.yaml`; ver README. Las respuestas de error (`application/problem+json`) se convierten en `ApiError` con un *middleware* del runtime generado; los fallos de red, en `ApiError(0)`. |
| Datos | TanStack Query v5: claves centralizadas (`src/api/queries.ts`), listas por cursor con `useInfiniteQuery`, `keepPreviousData` en series de métricas, reintentos solo ante 5xx/red. |
| Tiempo real | `src/api/stream.ts`: SSE con reconexión exponencial + *jitter*, vigilante de latidos (45 s), degradación a polling tras 3 fallos y resincronización al recuperar. `LiveProvider` invalida consultas por tipo de evento y anuncia cambios en una región `aria-live`. |
| Operaciones | `src/api/commands.ts`: `Idempotency-Key` por intento lógico, persistida en `sessionStorage`; se reutiliza tras fallos de red/5xx y se descarta tras un rechazo del servidor. `LiveProvider.track` sigue cada operación por SSE (`operation.updated`) y, si no llega, por polling (`getDeploymentOperation`/`getHostOperation`; PRE por `listEnvironments`). |
| Sesión | Cookie `admin_session` + CSRF en memoria (`X-CSRF-Token` de `GET /session`). Un 401 en cualquier petición abre un `<dialog>` modal de reautenticación sin perder la página. Las operaciones de host piden además la contraseña y el nombre de la operación (`reauthPassword`/`confirm`). |
| Permisos | `src/lib/permissions.ts`: rol efectivo por entorno (puede reducir el global), `pause`/`unpause` exigen admin en PRO. Las acciones no disponibles usan `aria-disabled` (siguen enfocables) y un tooltip con el motivo (rol, capacidad del despliegue, operación en curso, estado). |
| i18n | `src/i18n/es.ts` con claves tipadas; `t(key, params)`. Para otro idioma basta un catálogo con las mismas claves (comprobado en compilación). |

## Enrutado: history API con *fallback* en nginx

Se eligió `createBrowserRouter` frente a hash porque (1) las URLs son limpias y compartibles, (2) habilita
`viewTransition` en `<Link>`/`navigate` (solo con *data router*) y (3) el despliegue ya es nginx propio, donde el
*fallback* es trivial (`try_files $uri /index.html`) y `/assets/` devuelve 404 real si falta un fichero. El coste: cualquier
servidor que sirva `dist` debe reescribir a `index.html` (Vite dev/preview ya lo hacen). Las páginas se cargan con
`lazy` (code-splitting por ruta).

## Guías de Google *modern-web-guidance* aplicadas

Se consultaron con `npx modern-web-guidance@latest search/retrieve … --telemetry=false` (y `legacy-scan .`, 0 hallazgos).

| Guía | Dónde |
| --- | --- |
| `dialog` | `components/Dialog.tsx`: `<dialog>` + `showModal()`, `aria-labelledby`, título `h1`, **sin** `role`/`aria-modal`/trampa de foco/`inert`; `autofocus` en la acción segura (Cancelar); `overscroll-behavior: contain` en `dialog:modal` y `::backdrop`; `closedby` (`any` en paleta/ayuda, `none` en reautenticación y secreto de token con `cancel` interceptado como respaldo). |
| `menu` / popover | `components/Menu.tsx`: `popover="auto"` + `popovertarget`, `aria-expanded` sincronizado con `toggle`, navegación con flechas/Home/End, foco devuelto por el navegador. Posicionado con **anchor positioning** (`anchor-name`/`position-anchor`/`position-area` + `position-try-fallbacks`). |
| `tooltip` | `ActionButton`/`Hint`: `popover="hint"` + `interestfor`, `role="tooltip"`, `aria-describedby`; polyfill `interestfor` cargado **solo** si falta `interestForElement`. Se usa `aria-disabled` en vez de `disabled` para que el motivo sea alcanzable con teclado/hover. |
| `dark-mode` / `color` | Tokens en **oklch**; `color-scheme: light dark` + `light-dark()`; `color-mix(in oklch)` para fondos de estado; selector Sistema/Claro/Oscuro persistido (`localStorage`) y aplicado antes del primer pintado con un script externo (`/theme-init.js`, compatible con CSP). Los estados no dependen solo del color (texto + punto). |
| `same-document-transitions` / `motion` | `lib/theme.ts#withViewTransition` (cambio de tema) y `viewTransition` de React Router (navegación) con `view-transition-name: main-content`; todo se anula con `prefers-reduced-motion`. |
| `size-aware-styling` | `container-type` en `main` y `.card`: tablas que se transforman en tarjetas, `.kv` y rejillas según el ancho del contenedor, no del viewport. |
| `forms` / validación tras interacción | Validación nativa (`required`, `pattern` del contrato, `min/max`, `minlength`) y `:user-invalid` (estilo solo tras interactuar) + `:has(:user-invalid)` en la etiqueta del campo; confirmación escribiendo el nombre con `setCustomValidity`. |
| `form-fields-automatically-fit-contents` | `textarea { field-sizing: content }` con límites. |
| `break-up-long-tasks` | `lib/yield.ts`: `scheduler.yield()` (respaldo `setTimeout`) en el filtrado por lotes de logs; el visor de logs, además, está virtualizado (filas de altura fija, `contain: strict`). |
| `accessibility` | Landmarks (`banner`, `navigation`, `main`, `complementary`, regiones con nombre), enlace de salto, foco visible de 3 px, objetivos ≥ 44 px, `aria-live` para eventos, teclado completo (tablas, menús, paleta, gráficos con flechas), `inert` sobre `main` con el panel de navegación móvil abierto, tablas con `caption`/`scope`, gráficos con `role="img"` + resumen textual. |
| CSS moderno | CSS nesting, `@layer` (tokens → base → layout → components → utilities), propiedades lógicas, `text-wrap: balance/pretty`, `:has()`. |

## Seguridad y CSP

`default-src 'self'` sin CDN: fuentes locales (`@fontsource-variable/inter` y `jetbrains-mono`, solo subconjuntos
latin/latin-ext), sin scripts ni estilos en línea (React aplica `style` por CSSOM, que la CSP permite). La CSP, el
resto de cabeceras y el proxy SSE están en `nginx/`. El token CSRF solo vive en memoria; el secreto de un token CI se
muestra una vez en un diálogo modal y no se conserva. El CSV de auditoría neutraliza fórmulas (`'` ante `= + - @`).

## Diseño visual

Consola técnica densa pero legible: Inter (UI) y JetBrains Mono (digests, ids, logs), escala tipográfica y de espacios
en tokens, tarjetas con borde fino en lugar de sombras, insignias PRE/PRO fijas (cian/violeta), esqueletos para carga,
estados vacíos y de error con acción de reintento. Gráficos SVG propios (`components/charts.tsx`, ~170 líneas): línea/área
con huecos, cursor por puntero o teclado y resumen accesible; sin recharts. Grafo de dependencias SVG por niveles de arranque.

## Límites conocidos

- La tabla del contrato no ofrece un listado global de releases ni de operaciones: «últimos despliegues» agrega
  `listReleases` de hasta 12 despliegues; las operaciones solo se siguen desde la sesión que las lanza.
- PRE (activar/desactivar) devuelve una `Operation` sin `appId` útil, por lo que se sigue por `/environments` + SSE.
- Los eventos `Last-Event-ID` los reenvía el navegador al reconectar de forma nativa (`EventSource`); tras una reapertura
  manual se resincroniza por consulta.
