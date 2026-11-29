# syntax=docker/dockerfile:1
# The games server in one image: Matchday (/), Road Atlas (/race/), the admin panel (/admin/) and the API (/api).
# Build: docker compose build (or: docker build -t matchday .)

ARG NODE_VERSION=24

# ---------------------------------------------------------------- build everything
FROM node:${NODE_VERSION}-slim AS build
WORKDIR /app
# Dependencies first, so this layer is reused until a package.json or the lockfile changes.
# Every workspace's package.json must be here for npm ci (add new workspaces to this list).
COPY package.json package-lock.json ./
COPY games/match3/package.json games/match3/
COPY games/race/package.json games/race/
COPY server/package.json server/
COPY admin/package.json admin/
RUN npm ci --no-audit --no-fund
COPY games ./games
COPY server ./server
COPY admin ./admin
# Builds both games, the admin panel and the server bundle.
RUN npm run build

# ---------------------------------------------------------------- the server's runtime dependencies only
FROM node:${NODE_VERSION}-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY games/match3/package.json games/match3/
COPY games/race/package.json games/race/
COPY server/package.json server/
COPY admin/package.json admin/
RUN npm ci --omit=dev --workspace=server --include-workspace-root=false --ignore-scripts --no-audit --no-fund

# ---------------------------------------------------------------- runtime
FROM node:${NODE_VERSION}-slim
ENV NODE_ENV=production \
    PORT=3000 \
    UPLOAD_DIR=/app/uploads
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/server/package.json ./server/package.json
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/migrations ./server/migrations
COPY --from=build /app/games/match3/dist ./games/match3/dist
COPY --from=build /app/games/race/dist ./games/race/dist
COPY --from=build /app/admin/dist ./admin/dist
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--enable-source-maps", "server/dist/index.js"]
