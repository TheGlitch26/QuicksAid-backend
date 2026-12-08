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
| Resources | `hospitals`, `ambulances`, `pharmacies`, `geo/search` (address search; the place list stays in code, see phase 2), `reasons` (call types managed by the manager) |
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

### Phase 1 — Accounts and auth ✅
- [x] Schema: `User`, `Profile` (identity part), `Session`, `OtpCode`, `IdentityCheck`, `RegistryPerson`, `AuditEntry` (migration `phase1_accounts`)
- [x] DB-backed sessions: logout, blocking and password resets end sessions at once (token → 401 → frontend logs out)
- [x] `POST /auth/login` for all roles: citizen (phone + password), dispatcher / manager with `desk` rules (exact 400 / 403 texts, pending desk applied at login), admin two-step SMS code
- [x] Citizen sign-up: `/auth/identity/verify` (FIN + serial against `RegistryPerson`), `/auth/otp/request|verify`, `/auth/register` (409 on a taken phone or FIN)
- [x] `/auth/password/reset`, `/auth/password/change` (`invited` → `active`, other sessions end), `/auth/logout` (presence → offline)
- [x] Admin: `/admin/staff` list / invite / edit / block / activate (not self) / reset password (temporary password returned once), `/admin/audit`
- [x] SİMA routes answer 503 with a clear message (advanced feature)
- [x] Brute-force limits: 10 password tries per account per 15 min, SMS code 5 tries / 30 s resend / 5 per hour
- [x] Seed (`npm run db:seed`): the mock's demo accounts, demo citizen, registry, audit
- [x] Tests on a separate `rtttym_test` schema (58 in total)

Decisions made in phase 1:
- `POST /auth/password/change` returns the **User itself**, as `mockApi.js` and CONTRACT.md do (API.md's `{ user }` is outdated).
- Password reset: the frontend calls `/auth/otp/verify` and then `/auth/password/reset` with the **same code**, so verifying does not use the code up; reset does.
- Sign-up by ID card requires the FIN to exist in the registry and the serial to match (the mock accepted any FIN). Demo identities: `7RT3M9A` + `AZE87654321`, `4PL9Q2Z` + `AZE11223344`.
- Temporary staff passwords are `Tmp-` + 8 random characters (the mock used 4 digits).
- Development: `DEV_OTP_CODE=123456` in `.env` makes every SMS code predictable (like the mock's "any 6 digits"). Without it, codes are random and printed to the server log.
- `hasOpenWork()` (`src/domain/workload.ts`) always says "no" until calls (phase 4) and phone calls (phase 6) exist.

### Phase 2 — Reference data ✅
- [x] Schema: `Hospital`, `Ambulance`, `Pharmacy`, `Reason` (migration `phase2_reference`); seeded from `mock.js` (10 hospitals, 17 crews, 6 pharmacies, 30 call types)
- [x] `GET /hospitals` (inactive ones only for the admin; nearest first), `PATCH /admin/hospitals/:id` (emergency status, active, free beds; one audit entry per change)
- [x] `GET /ambulances` (`activeCall` for staff only), `POST /admin/ambulances` (code checked, 409 on a taken code, service must belong to the provider), `PATCH /admin/ambulances/:id` (in / out of service); crew changes publish `unit.updated` on the `units` channel
- [x] `GET /pharmacies` (hours or `null` = 24/7; nearest first), `GET /geo/search`
- [x] `/reasons`: public GET (anonymous and citizen → active SOS types; dispatcher → active; manager / admin → all), manager-only create / update with the mock's rules, audit texts and `reason.upserted` event
- [x] `reference.js`, `places.js`, `geo.js`, triage rules ported to `src/domain/` and `src/geo/`
- [x] Tests: 83 in total

Decisions made in phase 2:
- Distances are measured from optional `?lat=&lng=` on `/hospitals` and `/pharmacies`. The frontend does not send a location yet, so the default is the centre of the mock's demo map (`DEFAULT_ORIGIN`, `src/domain/geo.ts`).
- Places for `/geo/search` stay in code (`src/geo/geocoder.ts`) behind a `Geocoder` interface instead of a DB table: they are a stand-in until a real map service is chosen, which then replaces only that interface.
- `activeCall` on crews is always `null` until calls exist (phase 4: `src/domain/units.ts`).
- Real-time events are published on the in-process bus (`src/realtime/bus.ts`) now; phase 5 delivers them over WebSocket.
- Call-type names are compared with Azerbaijani case rules (`İnfarkt` = `infarkt`), and a renamed type is checked for the 60-character limit too (the mock checked it only on create).
- New crews start at a random point in the service area, as in the mock, until GPS exists.
- Local database: `prisma dev` serves every client from **one** PostgreSQL session, so a `search_path` set by one client stays for the others. `DATABASE_URL` therefore names `schema=public` explicitly, the tests reset `search_path` when they finish, and the test reset empties only the `rtttym_test` schema by name. `prisma migrate dev` needs `SHADOW_DATABASE_URL` (prisma dev's second port) because the shadow database cannot be created there.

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

## Texts the frontend dictionary does not have yet
The server sends these Azerbaijani texts; until `frontend/src/core/i18n/en.js` and `ru.js` get them, they show in Azerbaijani in every language. Full list with context: `src/lib/texts.ts` (marked `NEW`).
- Phase 0: `Tapılmadı.` · `Bu əməliyyat üçün icazəniz yoxdur.` · `Çox sayda cəhd edildi. Bir neçə dəqiqədən sonra yenidən yoxlayın.`
- Phase 2: `Ekipaj kodunu düzgün yazın, məsələn: TTY-30.` · `Bu briqada tipində belə xidmət yoxdur.` · `Briqadanın tipini və tərkibini yazın.` · audit action `Çağırış növü dəyişdi` (the mock logs it; the dictionary has no entry)
- Phase 1: `Telefon nömrəsi və ya şifrə yanlışdır.` · `Kodun vaxtı bitib. Yeni kod istəyin.` · `Bu FİN ilə şəxs reyestrdə tapılmadı.` · `Telefon nömrəsi təsdiqlənməyib. Kodu yenidən istəyin.` · `Bu nömrə ilə hesab artıq var. Daxil olun və ya şifrəni bərpa edin.` · `Bu şəxsiyyət vəsiqəsi ilə hesab artıq var. Daxil olun və ya şifrəni bərpa edin.` · `Şifrə ən azı 8 simvoldan ibarət olmalıdır.` · `SİMA ilə giriş hələ qoşulmayıb. Telefon nömrəsi və şifrə ilə daxil olun.` · `Müdir tapılmadı.` · `Ad və soyadı yazın.`

## Open questions (from frontend TODO / CONTRACT)
- Which triage protocol 103 uses (MPDS, CBD, internal) and who approves the rules.
- OTP: SMS provider (codes are logged for now; lifetime 5 min, 5 attempts, as implemented).
- Registry dates: keep `dd.MM.yyyy` text or move to ISO (frontend change is small).
- Help → support form has no endpoint yet (the receipt number is made in the browser).
