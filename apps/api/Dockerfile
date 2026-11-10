# syntax=docker/dockerfile:1
# Build context is the REPOSITORY ROOT (the API depends on the shared workspace package):
#   docker build -f apps/api/Dockerfile -t repairdesk-api .

ARG NODE_IMAGE=node:24-bookworm-slim

# ---------- build: full install, compile shared + api ----------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false
# Manifests first so the dependency layer is cached until a dependency actually changes.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,target=/root/.npm npm ci
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w @repairdesk/shared && npm run build -w @repairdesk/api

# ---------- prod-deps: production dependencies of the API workspace only ----------
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false NPM_CONFIG_AUDIT=false
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev -w @repairdesk/api

# ---------- runtime ----------
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production PORT=3001 STORAGE_LOCAL_DIR=/data/storage
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/packages/shared/package.json packages/shared/package.json
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY apps/api/package.json apps/api/package.json
COPY apps/api/migrations apps/api/migrations
# Fonts for receipts and labels (Arabic + Latin, SIL OFL)
COPY apps/api/assets apps/api/assets
# Uploaded photos live here: mount a volume (or move to object storage) in production.
RUN mkdir -p /data/storage && chown -R node:node /data
USER node
WORKDIR /app/apps/api
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
