# Shared contracts

This package owns the Zod schemas and inferred TypeScript types used by the backend and frontend. Keep schemas grouped by domain in `src/<domain>.schema.ts` and export them through the package subpath, such as `@time-manager/contracts/users`. The root entrypoint re-exports all domains for consumers that need the complete contract surface.

Database record schemas in `@time-manager/contracts/database` must match the tables and enums created by the Sequelize migrations (`backend/src/infrastructure/sequelize/migrations`). Schemas for sensitive identity records stay backend-internal, and responses are built by the backend output DTO mappers (`backend/src/controllers/dto`) so `password` and `token_hash` are never returned.

Reusable input building blocks (ids from URL params, `page`/`limit` pagination, paginated response envelope) live in `@time-manager/contracts/common`.

Validate HTTP request bodies in backend middleware or controllers. Validate HTTP responses in the matching frontend feature API module, then return typed domain data to pages and components. UI pages should not import Zod schemas or parse raw HTTP responses.