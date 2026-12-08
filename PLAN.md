# RTTTYM backend — plan

Goal: a TypeScript backend that replaces the frontend's in-memory demo server (`frontend/src/core/services/api/mockApi.js`)
one-to-one, with a real database. The frontend switches to it with `VITE_API_MODE=http`; no UI code changes.

**Source of truth (read only, never edited from here):**
- `frontend/docs/API.md` — business rules: who sees what, what the server computes.
- `frontend/docs/CONTRACT.md` and `openapi.yaml` — every field, enum and request body. `npm run contract:types` regenerates `src/contract/openapi.d.ts`.
- `frontend/src/core/services/api/mockApi.js` — the reference behaviour, including the Azerbaijani texts.
- `frontend/src/core/data/*` (triage, statuses, reference lists, seed) and `core/utils/*` (geo, stats, medication schedule) — pure logic to port to TypeScript.

## Rules that apply to every phase

1. **Same JSON as the mock.** Field names, string IDs with prefixes (`sos-…`, `ph-…`, `TTY-07`), ISO dates, `YYYY-MM-DD` for medication days, registry dates as `dd.MM.yyyy` text.
2. **Errors are `{ message, code }`.** `message` is shown to the user in a toast.
3. **User-visible server texts are Azerbaijani templates plus `params`,** copied word for word from `mockApi.js`, because the frontend translates them through `i18n/en.js` and `ru.js`. A text with a different wording shows untranslated.
4. **Permissions are enforced on the server:** roles, the dispatcher's desk, call ownership, and the `mustChangePassword` gate.
5. **Every admin and manager change goes to the audit log.** Accounts are blocked, never deleted.
6. **Business logic lives in services, not routes.** Each module: `routes.ts` (HTTP and Zod), `service.ts` (rules), `repo.ts` (Prisma).

## Stack

Node 22+ · TypeScript (strict, ESM) · Fastify 5 · Zod 4 · Prisma 7 + PostgreSQL (`@prisma/adapter-pg`) · JWT (jose) + sessions table · argon2 · `@fastify/websocket` · Vitest.
Local database: `npm run db:start` (`prisma dev`, no Docker needed) or `docker compose up -d`.

## Database outline

| Area | Tables |
| --- | --- |
| Accounts | `users` (all roles; staff columns nullable), `sessions`, `otp_codes`, `registry_people` (stand-in for the state ID registry) |
| Citizen | `profiles` (1:1 with user), `medical_records`, `family_connections` (FamilyMember and FamilyLink are two views of one row) |
| Resources | `hospitals`, `ambulances`, `pharmacies`, `places` (address search), `reasons` (call types managed by the manager) |
| Calls | `calls` (JSONB for address, forOther, refusal, manualClose, medical snapshot, doctor, voice, rating) + `call_events`, `call_messages`, `call_notes`, `family_replies`; Postgres sequence for `protocol` |
| Phone desk | `phone_calls` |
| Medications | `medications`, `intakes` (unique on med + date + time) |
| System | `notifications`, `audit_log` (append-only) |

## Phases

### Phase 0 — Foundation ✅
- [x] Project skeleton (ESM, strict TS), scripts, `.env` validated at startup
- [x] Prisma 7 + PostgreSQL wiring, `prisma dev` local DB, Docker Compose alternative
- [x] Error format `{ message, code }` for every failure (ApiError, bad JSON, 404, 500 without leaking details)
- [x] Zod `parse()` helper: only messages wrapped in `msg()` reach the user
- [x] JWT tokens, auth plugin (`request.auth`), `guard(roles)` with the `mustChangePassword` gate
- [x] CORS for the frontend origin, log redaction (tokens, passwords)
- [x] `GET /health` (200 / 503 by database state)
- [x] Contract types generated from `openapi.yaml`
- [x] Tests: health, error format, validation, env, tokens, guards (19)

### Phase 1 — Accounts and auth
- [ ] Schema: `users`, `sessions`, `otp_codes`, `registry_people`, `audit_log`, `profiles` (identity part)
- [ ] DB-backed `SessionStore`: revoked sessions and blocked accounts → 401 / 403
- [ ] `POST /auth/login` for all roles: citizen (phone + password), dispatcher / manager with `desk` rules (exact 400 / 403 texts), admin two-step OTP
- [ ] Citizen sign-up: `/auth/identity/verify` (method `id` against `registry_people`), `/auth/otp/request|verify` (code printed to the log by a console SMS provider), `/auth/register` (409 on a second account with the same FIN)
- [ ] `/auth/password/reset`, `/auth/password/change` (`invited` → `active`), `/auth/logout`
- [ ] Admin: `/admin/staff` CRUD, block / activate (not self), reset password (temporary password returned once), `/admin/audit`
- [ ] Stubs for SIMA routes (`/auth/sima/*`) that answer clearly "not available yet"

### Phase 2 — Reference data
- [ ] `hospitals` (inactive ones only for admin; sorted by distance), `PATCH /admin/hospitals/:id`
- [ ] `ambulances` (+ `activeCall` for staff), `POST/PATCH /admin/ambulances`
- [ ] `pharmacies` (open now / hours), `GET /geo/search` over seeded `places`
- [ ] `reasons`: visibility by role (anonymous and citizen / dispatcher / manager), manager create / update rules, audit
- [ ] Port `reference.js`, `places.js`, `geo.js` to `src/domain/`

### Phase 3 — Citizen data
- [ ] `GET/PATCH /profile` (registry fields read-only), `POST /profile/records` (hospital only)
- [ ] Family: invite (server invite code), accept (demo), update, delete; links: join by code (404 / 400 / 409), leave
- [ ] Medications CRUD, intakes upsert, notifications list and read-all

### Phase 4 — Calls (core)
- [ ] Port triage (`triage.js`, `triageRules.js` → built from `reasons`), status machine (`callStatus.js`), nearest-free-unit picker, ETA
- [ ] Citizen: `POST /calls` (triage, unit, medical snapshot, "for someone else" rules), `/calls/mine`, cancel (pending / accepted / on-way only), messages, rating, family replies
- [ ] Dispatcher: `GET /calls` visibility (own + own desk's pending; manager sees all), accept (409 if taken), `PATCH /calls/:id` (transitions, 409 on invalid; severity confirm / override; refusal; manual close with reason; address change; waiting-crew list; details correction), notes, transfer (manager), `POST /calls/phone`, `/registry/lookup`
- [ ] Events, citizen notifications and texts exactly as in `mockApi.js`

### Phase 5 — Real time
- [ ] `/ws?token=` with channels `calls`, `notifications`, `family`, `phone`, `staff`, `reasons` (+ `units`)
- [ ] Fan-out rules from API.md (manager: all calls; dispatcher: own + own desk's pending, incl. "taken by someone else"; citizen: own)
- [ ] `FamilyLink.call` snapshot pushed to emergency contacts on every status change

### Phase 6 — Phone desk and team
- [ ] Simulated telephony: ringing → answer / reject (forward to another ready phone dispatcher, 409 if none) / missed after 45 s; hold, end, dial-back (link to the open call), outcome
- [ ] Caller matching: `registered`, `repeat` (open call), 30-day `history`
- [ ] Presence, `GET /team` with today's stats, `PUT /team/:id/desk` with `pendingDesk` applied when work ends

### Phase 7 — Jobs and dev simulators
- [ ] Medication reminders at each dose time, "treatment ends" notice the day before `end`
- [ ] Dev-only (DEV_TOOLS): crew simulator (arrived → hosp-request → transporting → closed), incoming phone calls, demo SOS. These replace the frontend's `crewSimMs`, `phoneSimMs`, `simulateMs`

### Phase 8 — Seed and integration
- [ ] `prisma/seed.ts` ported from `frontend/src/core/data/mock.js`: same demo accounts (`DSP-0103 / demo1234`, `DSP-0117`, `MDR-0001`, `DSP-0124 / Tmp-4821`, blocked `DSP-0098`, `ADM-0001 / admin1234`, citizen) and data
- [ ] Run the frontend with `VITE_API_MODE=http` (needs a local `frontend/.env`; ask first) and walk every screen: citizen, phone desk, app desk, manager, admin
- [ ] Contract tests: responses checked against `openapi.yaml`

## Later (advanced, not in core)
SIMA login and registration · AI features · voice and file uploads (`POST /uploads`, multipart) · Web Push (VAPID) · real SMS provider · real telephony (SIP / WebRTC) and call recordings · crew tablet app endpoints · real geocoding (Nominatim / Google) · real ID registry · Redis for multi-instance WebSocket · shared `packages/shared` (types, triage, statuses) for web and mobile, which needs frontend changes.

## Open questions (from frontend TODO / CONTRACT)
- Which triage protocol 103 uses (MPDS, CBD, internal) and who approves the rules.
- OTP: provider, code lifetime, attempt limit (default for now: 5 min, 5 attempts).
- Registry dates: keep `dd.MM.yyyy` text or move to ISO (frontend change is small).
- Help → support form has no endpoint yet (the receipt number is made in the browser).
