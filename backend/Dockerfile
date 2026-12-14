FROM node:22-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
COPY shared/contracts/package.json ./shared/contracts/package.json
RUN npm ci

FROM base AS dev
COPY --chown=node:node backend ./backend
COPY --chown=node:node shared/contracts ./shared/contracts
WORKDIR /app/backend
EXPOSE 3000
# Apply pending migrations, load the development dataset (only when
# NODE_ENV=development; seeders run once per database), then start the API.
CMD ["sh", "-c", "npm run db:migrate && if [ \"$NODE_ENV\" = development ]; then npm run db:seed; fi && exec npm run dev"]

FROM base AS build
COPY backend ./backend
COPY shared/contracts ./shared/contracts
RUN npm run build --workspace time-manager-backend

FROM node:22-slim AS prod
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
COPY shared/contracts/package.json ./shared/contracts/package.json
RUN npm ci --omit=dev
COPY --from=build /app/backend/dist ./backend/dist
COPY --from=build /app/shared/contracts/dist ./shared/contracts/dist
EXPOSE 3000
# Apply pending migrations before starting the API (never seeds in production).
CMD ["sh", "-c", "node backend/dist/infrastructure/sequelize/cli.js migrate && exec node backend/dist/server.js"]
