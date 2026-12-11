# syntax=docker/dockerfile:1
# ZeroStress Cockpit: Images fuer API und Web aus einem Monorepo-Build.
#
#   docker build --target api -t zerostress-api .
#   docker build --target web -t zerostress-web \
#     --build-arg NEXT_PUBLIC_API_URL=https://cockpit.example.com/api ... .
#
# Keine Secrets im Image: Laufzeitwerte kommen aus der Umgebung, Secrets aus
# Azure Key Vault (KEY_VAULT_URL + Managed Identity). Die NEXT_PUBLIC_*-Werte
# sind keine Secrets, werden aber beim Bau in die Oberflaeche eingebrannt.

ARG NODE_IMAGE=node:22-bookworm-slim

# --- Abhaengigkeiten (inkl. Entwicklung, fuer den Build) ---------------------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/types/package.json packages/types/
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/worker-windows/package.json apps/worker-windows/
COPY apps/worker-exchange/package.json apps/worker-exchange/
# Optional: eigene CA fuer TLS-abfangende Proxys, nur waehrend des Baus (--secret id=ca,src=...)
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    npm ci --no-audit --no-fund

# --- Build -----------------------------------------------------------------
FROM deps AS build
ARG NEXT_PUBLIC_API_URL=http://localhost:3001
ARG NEXT_PUBLIC_APP_URL=http://localhost:3002
ARG NEXT_PUBLIC_ENTRA_CLIENT_ID=
ARG NEXT_PUBLIC_ENTRA_TENANT_ID=
ARG NEXT_PUBLIC_ENTRA_LOGIN_CLIENT_ID=
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL} \
    NEXT_PUBLIC_ENTRA_CLIENT_ID=${NEXT_PUBLIC_ENTRA_CLIENT_ID} \
    NEXT_PUBLIC_ENTRA_TENANT_ID=${NEXT_PUBLIC_ENTRA_TENANT_ID} \
    NEXT_PUBLIC_ENTRA_LOGIN_CLIENT_ID=${NEXT_PUBLIC_ENTRA_LOGIN_CLIENT_ID} \
    NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production
COPY tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY apps/web ./apps/web
RUN npm run build --workspace=@zerostress/types \
 && npm run build --workspace=@zerostress/core \
 && npm run build --workspace=@zerostress/api \
 && npm run build --workspace=@zerostress/web

# --- Nur Laufzeit-Abhaengigkeiten der API (ohne Web, ohne Entwicklung) -------
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY --from=deps /app/package.json /app/package-lock.json ./
COPY --from=deps /app/packages ./packages
COPY --from=deps /app/apps ./apps
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/ca; fi; \
    find /app/packages /app/apps -name node_modules -prune -exec rm -rf {} + ; \
    npm ci --omit=dev --no-audit --no-fund --workspace=@zerostress/api --workspace=@zerostress/core --workspace=@zerostress/types

# --- API -------------------------------------------------------------------
FROM ${NODE_IMAGE} AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/packages/core/node_modules ./packages/core/node_modules
COPY --from=prod-deps /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build /app/package.json ./
COPY --from=build /app/packages/types/package.json ./packages/types/
COPY --from=build /app/packages/types/dist ./packages/types/dist
COPY --from=build /app/packages/core/package.json ./packages/core/
COPY --from=build /app/packages/core/dist ./packages/core/dist
COPY --from=build /app/packages/core/scripts ./packages/core/scripts
COPY --from=build /app/apps/api/package.json ./apps/api/
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/drizzle ./apps/api/drizzle
COPY --from=build /app/apps/api/db ./apps/api/db
RUN mkdir -p /app/apps/api/data && chown -R node:node /app/apps/api/data
USER node
WORKDIR /app/apps/api
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||3001)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Migrationen und Audit-Haertung vor dem Start; beide sind wiederholbar
CMD ["sh", "-c", "node dist/db/migrate.js && node dist/db/harden.js && exec node dist/index.js"]

# --- Web -------------------------------------------------------------------
FROM ${NODE_IMAGE} AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3002
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3002/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
