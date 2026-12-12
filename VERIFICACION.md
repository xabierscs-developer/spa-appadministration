# VERIFICACION.md — lo ejecutado de verdad

Entorno: Windows, Node 24.16, Java 21, Docker 29.5, Google Chrome del sistema (`PW_CHANNEL=chrome`), Playwright 1.56.1.
Contrato: `app-hub/platform/openapi.yaml` **v1.3.0** (sha256 `889294ae2f959e56…`, fijado en `api-contract.json`; releído al final: sin cambios
desde la regeneración, huella coincidente). Cambios de 1.3.0 relevantes aquí: `POST /session` con `username` opcional (defecto `admin`).

| Comprobación | Comando | Resultado |
| --- | --- | --- |
| Cliente + huella | `npm run api:generate -- --update-hash` y luego `npm run api:generate` | OK, sin aviso de huella |
| Typecheck | `npm run typecheck` | OK |
| Lint | `npm run lint` | OK |
| Unitarias | `npm test` | 4 ficheros, 38/38 |
| Build | `npm run build` | OK |
| E2E local (Vite + mock) | `PW_CHANNEL=chrome npx playwright test` ×3 consecutivas | **82/82 en verde las 3 veces** (41 por proyecto: 1440 y 390; ~3 min cada una) |
| Docker build sin pasos previos | `docker build --build-context contract=../app-hub/platform -t app-hub/spa-appadministration:develop .` | OK; el cliente se genera dentro (la imagen no incluye Java ni `src/generated` previo) |
| Config nginx | `docker run --rm --read-only --tmpfs /tmp --entrypoint nginx … -t` | `syntax is ok` / `test is successful` |
| E2E contra la imagen | mock en contenedor (`HOST=0.0.0.0`, red Docker propia, publicado en 8183), imagen con `API_UPSTREAM=http://mock:8099`, `E2E_BASE_URL=http://127.0.0.1:18080 npx playwright test` | **82/82** (incluye axe, «consola limpia» → sin violaciones CSP, reconexión SSE a través de nginx) |
| `/healthz`, fallback, CSP | `curl` a la imagen | `/healthz` 200 `ok`; `/apps/app-b` devuelve `index.html` (200, `no-cache`); `/assets/nope.js` 404; CSP y resto de cabeceras presentes también en `/api/` |
| SSE sin bufferizar | `curl -N` a `/api/administration/v1/events` con sesión + `__mock/emit` | evento recibido ~30 ms tras emitirlo y latidos cada 2 s puntuales; no hizo falta cambiar nginx |

No se probó la variante `--build-arg CONTRACT_FROM=contract-remote` (la revisión remota aún es `null` y el repositorio puede ser privado).

## Diagnóstico de los 6 fallos E2E (causa → arreglo)

1. **Paleta Ctrl+K (1440 y 390)** — la paleta sí abría; fallaba el último tramo (enlace de salto con `Tab` tras `page.goto`).
   **Bug real de la app**: `Shell` usaba un `useRef` «primer render» para no mover el foco en la carga inicial; en `StrictMode` (dev) el efecto
   se monta dos veces y la segunda enfocaba `<main>`, así que `Tab` ya no llegaba al enlace de salto. Ahora se compara con la ruta anterior
   (`lastPath`). Aserciones intactas.
2. **Anuncio aria-live tras reconectar el SSE (1440 y 390)** — **defecto del proxy de desarrollo** (no de la app ni del mock): cuando el upstream
   cortaba la conexión, el proxy de Vite dejaba abierta la del navegador, `EventSource` no veía error y nunca reconectaba. `vite.config.ts` ahora
   destruye la respuesta si el upstream aborta (como hace nginx; confirmado también en la imagen). Además el test sondeaba con `waitForTimeout`:
   ahora espera la nueva petición a `/events`, el estado «En vivo» y el anuncio (sin sleeps).
3. **Login en escritorio** — no reproducible: 3/3 en verde tras los arreglos y varias pasadas completas. Los fallos observados coincidieron con
   ejecuciones solapadas/contrato regenerándose en `predev` (el contrato cambió de huella mientras corrían los tests). Sin cambios de código por este fallo.
4. **«Apagar PRE» en móvil** — **bug real de la app**: la bandeja fija «Actividad» (`.tray`) tapaba el botón en 390 px (Playwright:
   «`.tray` intercepts pointer events»; es además un fallo de WCAG 2.4.11). `Shell` mide la bandeja (`ResizeObserver`) y publica `--tray-size`;
   `main` y `scroll-padding` reservan ese espacio.

## Cambios por el contrato 1.3.0

- Login: campo «Usuario» (por defecto `admin`; en el modal de reautenticación, el usuario de la sesión) + contraseña; `POST /session` envía `username`.
  Mensaje de error: «Usuario o contraseña incorrectos.». Mock con cuentas `admin`/`operator`/`viewer`; `helpers.login` rellena el usuario si no es admin;
  nuevo test E2E del usuario por defecto y de un usuario distinto.
- `scripts/generate-api.mjs`: `API_CONTRACT_FILE` (ruta del contrato; la usa el Dockerfile).
- `Dockerfile`: etapas contrato (`contract` build-context o `contract-remote` con `CONTRACT_REVISION`) → cliente (JRE aislado, huella estricta) → build → nginx.
- `playwright.config.ts`: `E2E_BASE_URL` para probar una SPA ya servida; el mock acepta `HOST`.

## No verificado

- Firefox/Safari (solo Chrome). Los tooltips `interestfor` usan el polyfill en Chrome < 149 y no se probó su posicionamiento visual.
- Contra el backend real (`mic-appadministration`): solo contra `tests/mock-server/server.mjs`, que implementa mi lectura del contrato (el mock no valida
  los tokens CI ni el webhook con bearer de 1.3.0: la SPA no los usa).
- `legacy-scan` no se reejecutó tras el código final.
- `.github/` no se ha tocado: si el CI construye la imagen, debe pasar `--build-context contract=…` (o `CONTRACT_FROM=contract-remote` + `CONTRACT_REVISION`).
