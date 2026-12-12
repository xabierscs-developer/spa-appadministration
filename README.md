# spa-appadministration

Consola de administración de infraestructura (React + TypeScript + Vite) para `app-hub`:
resumen del servidor, aplicaciones PRE/PRO, despliegues y rollback, logs y métricas en tiempo real,
entornos, alertas, auditoría, operaciones del servidor, usuarios y tokens de CI.

Consume el contrato compartido `app-hub/platform/openapi.yaml` (v1.3.0) que implementa
`mic-appadministration`. Las decisiones de diseño y las guías aplicadas están en [DESIGN.md](DESIGN.md);
lo realmente ejecutado y verificado, en [VERIFICACION.md](VERIFICACION.md).

La rama base de desarrollo es `develop`.

## Requisitos

- Node.js 22 o superior.
- Java 17+ (solo para regenerar el cliente de la API; OpenAPI Generator es un `.jar`).
- Chromium/Chrome para los E2E (`npx playwright install chromium`, o `PW_CHANNEL=chrome|msedge`).

## Desarrollo

```sh
npm ci
npm run dev          # genera el cliente (predev) y arranca Vite en 127.0.0.1:5173
```

Vite redirige `/api/` a `http://127.0.0.1:8090` (cámbialo con `API_TARGET`). Sin backend, usa el mock del contrato:

```sh
npm run mock                                   # http://127.0.0.1:8099  (PORT=… para cambiarlo)
API_TARGET=http://127.0.0.1:8099 npm run dev   # contraseñas: administration-test-password (usuario admin),
                                               # operator-test-password, viewer-test-password
```

Si usas el microservicio real, arráncalo con `ADMIN_ORIGIN=http://localhost:5173` y `ADMIN_COOKIE_SECURE=false`.

### Scripts

| Script | Qué hace |
| --- | --- |
| `npm run api:generate` | Genera `src/generated/app-hub` (typescript-fetch) desde el contrato. Se ejecuta solo antes de dev/build/test/typecheck/lint. |
| `npm run typecheck` | `tsc --noEmit` estricto. |
| `npm run lint` | ESLint (typescript-eslint + react-hooks). |
| `npm test` | Vitest + Testing Library (lógica y componentes). |
| `npm run build` | Typecheck + build de producción en `dist/`. |
| `npm run test:e2e` | Playwright (escritorio 1440 y móvil 390) contra el mock del contrato; incluye axe-core. |

## Cliente de API generado desde el contrato

Mismo enfoque que `spa-libreriapuntoaparte` (`scripts/generate-api.mjs` + `api-contract.json`), pero con la
fuente **local por defecto** para no depender de URLs remotas:

- `api-contract.json` → `specification`: ruta al contrato (`../app-hub/platform/openapi.yaml`).
- **Huella fijada**: `specSha256`. Si el contrato cambia, la generación avisa; en CI (`CI=true`) o con
  `API_CONTRACT_STRICT=1` **falla**. Tras revisar el cambio: `npm run api:generate -- --update-hash`.
- **Revisión fijada para CI**: con `API_CONTRACT_SOURCE=remote` descarga `remote.repository@remote.revision`
  (debe ser un SHA de 40 caracteres, nunca una rama) y verifica también `specSha256`.
- El `.jar` del generador (`generatorVersion`) se cachea en `.cache/openapi` y solo se descarga de Maven Central si falta.
- Se normaliza `Set<T>` → `Array<T>` en los modelos: el generador traduce `uniqueItems` a `Set`, que `JSON.stringify` serializa como `{}`.

`src/generated/` y `.cache/` no se versionan.

## Enrutado: history API (no hash)

Se usa `createBrowserRouter` (rutas limpias, `viewTransition` en la navegación). Requiere que el servidor
responda `index.html` en cualquier ruta de la SPA: Vite lo hace en desarrollo y `nginx/default.conf.template`
lo hace en producción (`try_files $uri /index.html`). Detalle en [DESIGN.md](DESIGN.md).

## Docker

El cliente de API se genera **dentro** del Dockerfile (etapa con JRE aislado, que no llega a la imagen final), sin pasos previos:

```sh
# contrato local como build-context adicional (comando exacto, desde esta carpeta)
docker build --build-context contract=../app-hub/platform -t app-hub/spa-appadministration:develop .

# alternativa remota, con revisión fijada (SHA de 40 caracteres, nunca una rama)
docker build --build-arg CONTRACT_FROM=contract-remote --build-arg CONTRACT_REVISION=<sha> -t app-hub/spa-appadministration:develop .

docker run --rm -p 8080:8080 -e API_UPSTREAM=http://mic:8090 app-hub/spa-appadministration:develop
```

- La etapa `api` ejecuta `scripts/generate-api.mjs` con `API_CONTRACT_FILE=/contract/openapi.yaml` y `API_CONTRACT_STRICT=1`: si la huella
  `specSha256` de `api-contract.json` no coincide con el contrato recibido, el build falla. `src/generated` está en `.dockerignore`.
- Multi-etapa: contrato → cliente → verificación (tsc + vitest + vite build) → `nginxinc/nginx-unprivileged` (usuario 101, puerto 8080).
- `API_UPSTREAM` (defecto `http://mic:8090`) y `NGINX_RESOLVER` (defecto `127.0.0.11`) se aplican con `envsubst` al arrancar.
  La configuración con los valores por defecto ya viene renderizada en la imagen, de modo que
  `docker run --read-only --tmpfs /tmp --entrypoint nginx … -t` valida la configuración real.
- `/api/` se proxifica con soporte SSE: `proxy_buffering off`, `proxy_read_timeout 1h`, `gzip off`, HTTP/1.1.
- Cabeceras: CSP `default-src 'self'` (sin CDN ni fuentes externas), `X-Content-Type-Options`, `Referrer-Policy`,
  `Permissions-Policy`, `X-Frame-Options` + `frame-ancestors`, COOP/CORP. Caché inmutable en `/assets/`, `no-cache` en `index.html`.
- `/healthz` y `HEALTHCHECK` incluidos.
- Probar la imagen contra el mock: el mock acepta `HOST=0.0.0.0`; con ambos en la misma red Docker y el mock publicado en el puerto
  de `E2E_MOCK_PORT`, `E2E_BASE_URL=http://127.0.0.1:<puerto> npx playwright test` ejecuta los E2E contra la imagen (sin levantar Vite).
El despliegue conjunto está en `app-hub/apps/appadministration`.

## Funciones

Resumen (host, PRE/PRO, alertas, backup, últimos despliegues; SSE `/events` con reconexión y *fallback* a polling) ·
Aplicaciones (tabla/detalle, acciones con permisos y capacidades, dependencias) · Despliegues (historial por cursor, release por digest, rollback con comparación) ·
Logs SSE (filtros, pausa, descarga, virtualización) · Entornos (interruptor PRE con TTL) · Métricas (rango y paso) ·
Alertas y canales · Auditoría (filtros, cursor, CSV) · Servidor (operaciones de host con nombre + contraseña) · Usuarios y tokens CI.

Atajos: `Ctrl+K` paleta de comandos, `g` + letra para navegar, `?` ayuda. Tema claro/oscuro/sistema persistido.
Textos centralizados en `src/i18n/es.ts` (para añadir inglés: crear `en.ts` y registrarlo en `src/i18n/index.ts`).

## Publicación

Sirve `dist` (o la imagen) bajo el mismo origen HTTPS que la API. Configura ese origen en `ADMIN_ORIGIN` del
microservicio y activa `ADMIN_COOKIE_SECURE=true`.
