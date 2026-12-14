# Backend image (Express API). Build context: the repository root, because
# the backend is an npm workspace that depends on shared/contracts.
#
# Stages:
#   base       Node runtime, npm workspace manifests, healthcheck, non-root user
#   deps       all backend + contracts dependencies (dev included)
#   dev        hot reload with tsx watch (sources are bind-mounted by compose)
#   build      compiles contracts and backend to JavaScript
#   prod-deps  production dependencies of the backend workspace only
#   prod       compiled code + production dependencies, nothing else

# Single place to bump Node: keep the same major in frontend/Dockerfile and CI.
ARG NODE_VERSION=22

# ---------------------------------------------------------------------------
# base: shared by every stage below.
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-slim AS base
WORKDIR /app
# The official image ships an unprivileged "node" user (uid 1000). Give it the
# work directory and drop root for every following instruction, so files
# created by npm (node_modules, dist, caches) belong to that user.
RUN chown node:node /app
USER node
# Only the manifests: dependency layers stay cached until they change. Every
# workspace manifest is copied because `npm ci` checks the whole lockfile.
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node backend/package.json ./backend/package.json
COPY --chown=node:node frontend/package.json ./frontend/package.json
COPY --chown=node:node shared/contracts/package.json ./shared/contracts/package.json
EXPOSE 3000
# Liveness probe on the public health route. Node's built-in fetch is used so
# the image needs no curl. start-period leaves time for migrations (and seeds
# in dev) to run before failures count.
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

# ---------------------------------------------------------------------------
# deps: full dependency tree of the backend and the contracts package (dev
# dependencies included: tsx, typescript, biome). Frontend deps are skipped.
# ---------------------------------------------------------------------------
FROM base AS deps
RUN npm ci --workspace time-manager-backend --workspace @time-manager/contracts \
  && npm cache clean --force

# ---------------------------------------------------------------------------
# dev: used by compose.override.yaml. compose bind-mounts backend/src and
# shared/contracts/src over the copies below for hot reload.
# ---------------------------------------------------------------------------
FROM deps AS dev
COPY --chown=node:node backend ./backend
COPY --chown=node:node shared/contracts ./shared/contracts
WORKDIR /app/backend
# Apply pending migrations, load the development dataset (only when
# NODE_ENV=development; seeders run once per database), then start the API
# in watch mode. `exec` makes npm PID 1 so it receives stop signals.
CMD ["sh", "-c", "npm run db:migrate && if [ \"$NODE_ENV\" = development ]; then npm run db:seed; fi && exec npm run dev"]

# ---------------------------------------------------------------------------
# build: compile TypeScript (the backend build script builds contracts first).
# ---------------------------------------------------------------------------
FROM deps AS build
COPY --chown=node:node backend ./backend
COPY --chown=node:node shared/contracts ./shared/contracts
RUN npm run build --workspace time-manager-backend

# ---------------------------------------------------------------------------
# prod-deps: runtime dependencies of the backend workspace only. npm also
# links @time-manager/contracts (a workspace dependency) and installs its own
# runtime deps (zod); frontend and dev dependencies are left out.
# ---------------------------------------------------------------------------
FROM base AS prod-deps
ENV NODE_ENV=production
RUN npm ci --omit=dev --workspace time-manager-backend --include-workspace-root=false \
  && npm cache clean --force

# ---------------------------------------------------------------------------
# prod: used by compose.prod.yaml. Runs as the "node" user (inherited).
# ---------------------------------------------------------------------------
FROM prod-deps AS prod
# Compiled output only: no TypeScript sources, no dev tooling.
COPY --from=build --chown=node:node /app/backend/dist ./backend/dist
COPY --from=build --chown=node:node /app/shared/contracts/dist ./shared/contracts/dist
WORKDIR /app/backend
# Apply pending migrations with the compiled CLI (never seeds in production),
# then replace the shell with the API process so it receives stop signals.
CMD ["sh", "-c", "node dist/infrastructure/sequelize/cli.js migrate && exec node dist/server.js"]
