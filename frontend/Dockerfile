# Frontend image (React + Vite). Build context: the repository root, because
# the frontend is an npm workspace that depends on shared/contracts.
#
# Stages:
#   base   Node runtime, npm workspace manifests, non-root user
#   deps   frontend + contracts dependencies (dev included: vite, plugins)
#   dev    Vite dev server with HMR (sources are bind-mounted by compose)
#   build  builds the static bundle into frontend/dist
#   prod   unprivileged nginx serving the static bundle, no Node at all

# Single place to bump Node: keep the same major in backend/Dockerfile and CI.
ARG NODE_VERSION=22

# ---------------------------------------------------------------------------
# base: shared by every Node stage below.
# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-slim AS base
WORKDIR /app
# Run as the unprivileged "node" user (uid 1000) of the official image; it
# owns the work directory so npm and Vite can write node_modules, dist and
# their caches.
RUN chown node:node /app
USER node
# Only the manifests: dependency layers stay cached until they change. Every
# workspace manifest is copied because `npm ci` checks the whole lockfile.
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node backend/package.json ./backend/package.json
COPY --chown=node:node frontend/package.json ./frontend/package.json
COPY --chown=node:node shared/contracts/package.json ./shared/contracts/package.json

# ---------------------------------------------------------------------------
# deps: dependency tree of the frontend and the contracts package. Backend
# dependencies are skipped.
# ---------------------------------------------------------------------------
FROM base AS deps
RUN npm ci --workspace time-manager-frontend --workspace @time-manager/contracts \
  && npm cache clean --force

# ---------------------------------------------------------------------------
# dev: used by compose.override.yaml. compose bind-mounts frontend/src and
# shared/contracts/src over the copies below for hot module replacement.
# ---------------------------------------------------------------------------
FROM deps AS dev
COPY --chown=node:node frontend ./frontend
COPY --chown=node:node shared/contracts ./shared/contracts
WORKDIR /app/frontend
EXPOSE 5173
# Listen on every interface so the proxy container can reach Vite.
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]

# ---------------------------------------------------------------------------
# build: produce the static bundle (prebuild compiles the contracts first).
# ---------------------------------------------------------------------------
FROM deps AS build
COPY --chown=node:node frontend ./frontend
COPY --chown=node:node shared/contracts ./shared/contracts
RUN npm run build --workspace time-manager-frontend

# ---------------------------------------------------------------------------
# prod: used by compose.prod.yaml. nginx-unprivileged (maintained by NGINX)
# runs as the non-root "nginx" user and therefore listens on 8080.
# ---------------------------------------------------------------------------
FROM nginxinc/nginx-unprivileged:1.30-alpine AS prod
# Replace the default site with the SPA config (history fallback, caching).
COPY nginx/frontend.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 8080
