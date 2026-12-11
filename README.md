# RTTTYM backend

TypeScript API for the RTTTYM frontend (`../frontend`). Fastify + Prisma + PostgreSQL.
The JSON contract is defined by `../frontend/docs` (API.md, CONTRACT.md, openapi.yaml). Progress: [PLAN.md](PLAN.md).

## Run locally

```bash
npm install
cp .env.example .env          # then set JWT_SECRET (32+ random characters)

npm run db:start              # local PostgreSQL via `prisma dev` (no Docker needed)
npx prisma dev ls             # copy its DATABASE_URL into .env and add &schema=public
#   or: docker compose up -d  → DATABASE_URL=postgresql://rtttym:rtttym@localhost:5432/rtttym?schema=public

npm run db:generate           # Prisma client
npm run db:deploy             # create the tables
npm run db:seed               # demo accounts, hospitals, crews, pharmacies, call types (safe to run again)
npm run dev                   # http://localhost:8080  ·  GET /health
```

API base: `http://localhost:8080/api/v1` (frontend `VITE_API_URL`), WebSocket: `ws://localhost:8080/ws` (from phase 7).

## Demo accounts (after `db:seed`)

Same as the frontend's demo buttons. With `DEV_OTP_CODE=123456` in `.env`, every SMS code is `123456`; otherwise the code is printed in the server log (`SMS → …`).

| Who | Login | Password |
| --- | --- | --- |
| Citizen | `+994 50 555 12 34` | `demo1234` |
| Citizen (owns family code TTY-5512) | `+994 50 555 55 12` | `demo1234` |
| Citizen (owns family code TTY-7340) | `+994 70 734 00 73` | `demo1234` |
| App desk | `DSP-0103`, desk `app` | `demo1234` |
| Phone desk | `DSP-0117`, desk `phone` | `demo1234` |
| Manager | `MDR-0001`, desk `manager` | `demo1234` |
| Invited (must change password) | `DSP-0124` | `Tmp-4821` |
| Blocked | `DSP-0098` | `demo1234` |
| Admin (+ SMS code) | `ADM-0001` | `admin1234` |
| Crew tablet (`/ekipaj`), any vehicle on the line | `TTY-07`, `TTY-03`, … | `demo1234` |

Family demo: sign in as the citizen, Profile → Ailə → «Kodla qoşul» with `TTY-5512`, then sign in as Leyla and accept it under her family members.

Calls demo: the seed has the mock's 17 calls. The app desk (`DSP-0103`) sees its own calls and the waiting `sos-418`; the phone desk (`DSP-0117`) sees `ph-0410`, `ph-0415`, `ph-0398`; the manager sees all. A citizen's SOS lands in the app desk's queue. With the link above accepted, Leyla's SOS shows on the citizen's family card. The phone desk's FIN lookup knows `3KD72PA` (Tamara Orlova) and `6HN21VX` (Akif Məlikov). The level is only Qırmızı or Sadə: the triage suggests it (a red call type or a danger word in the note) and the dispatcher confirms or changes it with a reason. A government SOS has no hospital until the dispatcher picks one at `hosp-selected`. A crew records its own steps on the tablet (`/ekipaj`, e.g. `TTY-03`, whose call `sos-416` is on the way): arrived, hospitalisation request, transporting, handed over or helped on the spot; the dispatcher answers the hospitalisation request. Vehicles without a signed-in tablet do not move on their own yet (the simulator is phase 9): the dispatcher records their steps. `TTY-05` is in service and cannot sign in.

Citizen sign-up with an ID card: FIN `7RT3M9A` + serial `AZE87654321`, or `4PL9Q2Z` + `AZE11223344` (stand-in registry).

## Tests

`npm test` needs the local database running. Tests use their own schema (`rtttym_test`), recreated on every run, so your dev data is never touched. Keep `schema=public` in `DATABASE_URL`: prisma dev shares one session between clients (see PLAN.md → phase 2 decisions).

## Scripts

| Script | What it does |
| --- | --- |
| `dev` | Start with reload (tsx watch) |
| `build` / `start` | Compile to `dist/` and run it |
| `typecheck` / `test` | `tsc --noEmit` / Vitest |
| `db:start` / `db:stop` | Local PostgreSQL (`prisma dev`, server name `rtttym`) |
| `db:migrate` / `db:deploy` | Create and apply migrations (dev; needs `SHADOW_DATABASE_URL` with prisma dev) / apply only (prod) |
| `db:seed` / `db:reset` | Demo data / wipe the database, re-apply migrations and seed |
| `db:generate` / `db:studio` | Prisma client / database browser |
| `contract:types` | Regenerate `src/contract/openapi.d.ts` from `../frontend/docs/openapi.yaml` |

## Layout

```
src/
  server.ts            process entry: env → db → listen → graceful shutdown
  app.ts               buildApp(deps): plugins + routes, no listen (used by tests)
  routes.ts            everything under /api/v1, one module per API.md section
  config/env.ts        environment variables, validated with Zod
  context.ts           AppContext: db, sessions, otp, sms, rate limits (app.ctx)
  auth/                tokens (JWT), sessions (DB), SMS codes, passwords, guard(roles)
  plugins/errors.ts    every error → { message, code }
  lib/                 errors, texts (every user-facing string), validation, phone, ID card, ids, rate limit
  domain/              contract mappers and shared rules: triage, call statuses, geo, busy crews, family call view
  db/prisma.ts         Prisma client (pg adapter, ?schema= support), ping
  services/sms.ts      SMS sender (console for now)
  seed/                demo data, used by prisma/seed.ts and the tests
  modules/<area>/      routes.ts (HTTP + Zod) · service.ts (rules)
  contract/            generated types from openapi.yaml
  generated/prisma/    generated Prisma client (git-ignored)
prisma/                schema.prisma, migrations, seed.ts
test/                  Vitest, app.inject() with fake dependencies
```

## Conventions

- Errors: `throw conflict(T.someText)`, `notFound(…)`, … from `src/lib/errors.ts`. Every user-facing text lives in `src/lib/texts.ts`, in Azerbaijani. Reuse a text that already exists in `frontend/src/core/i18n/en.js` when possible so it gets translated; mark new ones `// NEW`.
- Validation: `parse(schema, request.body)`. Only messages wrapped in `msg('…')` reach the user.
- Protect a route with `preHandler: guard(['admin'])`; read the caller with `caller(request)`.
