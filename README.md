# spa-appadministration

Panel React de administración de aplicaciones con apartados PRE y PRO.

Consume la API de `mic-appadministration` siguiendo el contrato compartido
`platform/openapi.yaml` del repositorio `xabierscs-developer/app-hub`.
La primera aplicación es `libreria-punto-aparte`.

La rama base de desarrollo es `develop`.

## Desarrollo

Requiere Node.js 22 o superior. Arranca primero `mic-appadministration` con
`ADMIN_ORIGIN=http://localhost:5173` y `ADMIN_COOKIE_SECURE=false`.

```sh
npm ci
npm run dev
```

Abre `http://localhost:5173`. Vite redirige `/api/administration` al microservicio
en `127.0.0.1:8090`. El acceso utiliza la contraseña configurada en el servidor.
El panel consulta el estado cada tres segundos, muestra las operaciones activas
y pide confirmación para parar, reiniciar o apagar PRO.

Si se pierde una respuesta, el panel permite reintentar con la misma clave de
idempotencia, incluso después de recargar la página.

## Verificación y publicación

```sh
npm run build
npx playwright install chromium
npm run test:e2e
```

Las pruebas usan respuestas simuladas de la API y comprueban escritorio y móvil.
Para usar Edge instalado, configura `PW_CHANNEL=msedge`.

Publica `dist` mediante el mismo origen HTTPS que la API, con un proxy para
`/api/administration/`. Configura ese origen en `ADMIN_ORIGIN` del microservicio
y activa `ADMIN_COOKIE_SECURE=true`.
