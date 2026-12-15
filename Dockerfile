# syntax=docker/dockerfile:1.7

# ---- 0. Fuente del contrato OpenAPI ------------------------------------------------------------
# Por defecto es un build-context adicional con el directorio platform/ de app-hub:
#   docker build --build-context contract=../app-hub/platform -t app-hub/spa-appadministration:develop .
# Sin build-context local, usa un argumento remoto con revision fijada (SHA de 40 caracteres, nunca una rama):
#   docker build --build-arg CONTRACT_FROM=contract-remote --build-arg CONTRACT_REVISION=<sha> -t ... .
# En ambos casos scripts/generate-api.mjs verifica la huella `specSha256` de api-contract.json y falla si no coincide.
ARG CONTRACT_FROM=contract

FROM alpine:3.25 AS contract-download
ARG CONTRACT_REPOSITORY=xabierscs-developer/app-hub
ARG CONTRACT_REVISION=
RUN apk add --no-cache ca-certificates
RUN test -n "$CONTRACT_REVISION" && echo "$CONTRACT_REVISION" | grep -Eq '^[0-9a-f]{40}$' \
    || { echo "CONTRACT_REVISION debe ser un SHA de 40 caracteres" >&2; exit 1; }
RUN mkdir /platform && wget -q -O /platform/openapi.yaml "https://raw.githubusercontent.com/${CONTRACT_REPOSITORY}/${CONTRACT_REVISION}/platform/openapi.yaml"

FROM scratch AS contract-remote
COPY --from=contract-download /platform/openapi.yaml /openapi.yaml

FROM ${CONTRACT_FROM} AS contract-source

# ---- 1. Cliente de API tipado: unico paso que necesita Java ------------------------------------
# OpenAPI Generator es un .jar; el JRE queda aislado en esta etapa y no llega a la imagen final.
FROM node:22-bookworm-slim AS api
RUN apt-get update \
    && apt-get install -y --no-install-recommends default-jre-headless ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /workspace
COPY api-contract.json ./
COPY scripts/generate-api.mjs scripts/
COPY --from=contract-source openapi.yaml /contract/openapi.yaml
RUN API_CONTRACT_FILE=/contract/openapi.yaml API_CONTRACT_STRICT=1 node scripts/generate-api.mjs

# ---- 2. Verificacion y compilacion de la SPA ---------------------------------------------------
FROM node:22-bookworm-slim AS build
WORKDIR /workspace
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
COPY --from=api /workspace/src/generated src/generated
# Se invocan las herramientas directamente: los scripts npm regeneran el cliente (ya generado en la etapa anterior).
RUN npx tsc --noEmit && npx vitest run && npx vite build

# ---- 3. Servidor estático endurecido ----------------------------------------------------------
FROM nginxinc/nginx-unprivileged:1.31.7-alpine3.24
ENV API_UPSTREAM=http://mic:8090 \
    NGINX_RESOLVER=127.0.0.11 \
    NGINX_ENVSUBST_OUTPUT_DIR=/tmp
USER root
RUN apk upgrade --no-cache
COPY nginx.conf /etc/nginx/nginx.conf
COPY nginx/security-headers.conf /etc/nginx/security-headers.conf
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
# El entrypoint renderiza la plantilla en /tmp (el compose de produccion usa read_only: true y /etc/nginx no es escribible);
# conf.d/default.conf es un enlace a ese resultado. `nginx -t` se valida con el entrypoint:
#   docker run --rm --read-only --tmpfs /tmp <imagen> nginx -t
RUN rm -f /etc/nginx/conf.d/default.conf && ln -s /tmp/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/dist /usr/share/nginx/html
USER 101:101
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
