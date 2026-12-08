# RTTTYM backend

TypeScript API for the RTTTYM frontend (`../frontend`). Fastify + Prisma + PostgreSQL.
The JSON contract is defined by `../frontend/docs` (API.md, CONTRACT.md, openapi.yaml). Progress: [PLAN.md](PLAN.md).

## Run locally

```bash
npm install
cp .env.example .env          # then set JWT_SECRET (32+ random characters)

npm run db:start              # local PostgreSQL via `prisma dev` (no Docker needed)
npx prisma dev ls             # copy its DATABASE_URL into .env
#   or: docker compose up -d  → DATABASE_URL=postgresql://rtttym:rtttym@localhost:5432/rtttym

npm run db:generate           # Prisma client
npm run dev                   # http://localhost:8080  ·  GET /health
```

API base: `http://localhost:8080/api/v1` (frontend `VITE_API_URL`), WebSocket: `ws://localhost:8080/ws` (from phase 5).

## Scripts

| Script | What it does |
| --- | --- |
| `dev` | Start with reload (tsx watch) |
| `build` / `start` | Compile to `dist/` and run it |
| `typecheck` / `test` | `tsc --noEmit` / Vitest |
| `db:start` / `db:stop` | Local PostgreSQL (`prisma dev`, server name `rtttym`) |
| `db:migrate` / `db:deploy` | Create and apply migrations (dev) / apply only (prod) |
| `db:generate` / `db:studio` | Prisma client / database browser |
| `contract:types` | Regenerate `src/contract/openapi.d.ts` from `../frontend/docs/openapi.yaml` |

## Layout

```
src/
  server.ts            process entry: env → db → listen → graceful shutdown
  app.ts               buildApp(deps): plugins + routes, no listen (used by tests)
  routes.ts            everything under /api/v1, one module per API.md section
  config/env.ts        environment variables, validated with Zod
  auth/                tokens (JWT), auth plugin, guard(roles), roles
  plugins/errors.ts    every error → { message, code }
  lib/                 ApiError helpers, parse() + msg() validation, prefixed ids
  db/prisma.ts         Prisma client (pg adapter), ping
  modules/<area>/      routes.ts · service.ts · repo.ts
  contract/            generated types from openapi.yaml
  generated/prisma/    generated Prisma client (git-ignored)
prisma/                schema.prisma, migrations, seed.ts
test/                  Vitest, app.inject() with fake dependencies
```

## Conventions

- Errors: `throw conflict('…')`, `notFound('…')`, … from `src/lib/errors.ts`. The message is shown to the user, so write it in Azerbaijani and, when possible, reuse a text that already exists in `frontend/src/core/i18n/en.js` so it gets translated.
- Validation: `parse(schema, request.body)`. Only messages wrapped in `msg('…')` reach the user.
- Protect a route with `preHandler: guard(['admin'])`; read the caller with `caller(request)`.
