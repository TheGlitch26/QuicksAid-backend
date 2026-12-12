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
| Calls | `Call` (one row per call; JSON columns for address, forOther, refusal, manualClose, medical snapshot, doctor, voice, rating, and the lists: events, messages, notes, family replies), `Counter` (`protocol` numbers) |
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

### Phase 3 — Citizen data ✅
- [x] Schema: `MedicalRecord`, `FamilyMember` (both sides of a family link), `Medication`, `Intake`, `Notification` (migration `phase3_citizen`)
- [x] `GET/PATCH /profile`: registry fields (name, age, birth date, ID card, ID photo) are ignored in a PATCH; blood group from the 8 values; photo as a JPEG / PNG / WebP data URL up to 1 MB
- [x] `POST /profile/records`: citizens get 403; the admin stands in for the hospital integration (body adds `userId`; audited)
- [x] Family: invite (server makes a unique `TTY-1234` code; max 10 members), share switches, delete, accept; links: join by code (400 format / own code, 409 repeat, 404 unknown or already used, 429 after 10 tries in 15 min), leave
- [x] Medications CRUD with the form's rules and texts, `PUT /intakes` (one answer per medication + day + time), `GET /intakes` (last 60 days)
- [x] Notifications: list (newest first) and read-all for every role; `notify()` stores one and publishes `notification.created` to that user
- [x] Seed: the demo citizen's records, family, 4 medications with 6 days of doses, 3 notifications; Leyla Həsənova (`+994 50 555 55 12`) and Rəşad Quliyev (`+994 70 734 00 73`, both `demo1234`) own the demo codes TTY-5512 and TTY-7340
- [x] Tests: 115 in total

Decisions made in phase 3:
- **Family link = one row.** `FamilyMember` is the owner's invite; when another citizen joins with its code, the same row records them (`linkedUserId`) and they see it as their `FamilyLink`. Joining only *requests*: the owner's `POST /family/:id/accept` approves it (the frontend's "Demo: qəbul edilmiş say" button). Codes have only 4 digits, so joining alone never gives access, and attempts are rate-limited.
- Accepting a member nobody has joined yet is the frontend's demo button: allowed only with `DEV_TOOLS`; otherwise 400.
- Someone joining an invite the owner had marked accepted sets it back to pending: the owner confirms who actually joined.
- A code already used by another citizen answers 404 like an unknown code (it reveals nothing about other people).
- Leaving a link frees the code (the invite waits as before). When the owner deletes the member, the link just disappears for the other side (the contract has no "link removed" event).
- `FamilyLink.relation` is always `Yaxın`: the owner's description ("Qızı") says what the *other* person is to the owner and cannot be turned around. `FamilyLink.call` is `null` until phase 4.
- The phone number cannot be changed through `PATCH /profile` (it is the citizen's login): a different number → 400. Changing it needs an SMS code to the new number (later).
- Medication days and "today" use Baku time (`src/lib/dates.ts`), not the server's time zone. `start` defaults to today; amounts equal to 1 are not stored (as the frontend does).
- Real-time messages for one user carry `userIds` on the bus (`src/realtime/bus.ts`); the WebSocket layer (phase 5) delivers them only to those users.
- Invite codes: 9 000 possible values in the `TTY-1234` format the frontend checks. Enough for now; a longer format needs a small frontend change.

### Phase 4 — Calls (core) ✅
- [x] Schema: `Call`, `Counter` (migration `phase4_calls`)
- [x] Triage from the `reasons` catalogue, status machine (`src/domain/callStatus.ts`), nearest-free-crew picker and ETA
- [x] Citizen: `POST /calls` (triage, crew, medical snapshot, "for someone else" rules), `/calls/mine`, cancel (pending / accepted / on-way only), messages, rating, family replies
- [x] Dispatcher: `GET /calls` visibility (own + own desk's pending; manager sees all), accept (409 if taken), `PATCH /calls/:id` (transitions, 409 on invalid; severity confirm / change with a reason; refusal; manual close with reason; address change; waiting-crew list; details correction; provider, service, hospital, crew), notes, transfer (manager), `POST /calls/phone`, `/registry/lookup`
- [x] Events, citizen notifications and texts as in `mockApi.js`
- [x] `Ambulance.activeCall` from open calls; a manager's desk change waits until the dispatcher's last call is closed (applied on close, cancel, transfer and at login)
- [x] `FamilyLink.call` and family notifications (`{name}: {status}`) on the SOS and every status change
- [x] Seed: the mock's 17 demo calls (queues, busy crews, hospital phase, closed ones with ratings, two in Nigar's history)
- [x] Tests: 146 in total; contract check: 121 responses match `openapi.yaml`

Decisions made in phase 4:
- **One row per call.** The timeline, chat, internal notes and family replies are JSON lists in the call row: they are always read and written with the call and stay small. Every write checks a `version` column, so two dispatchers never overwrite each other; the loser retries on fresh data (two "accept" clicks at once: one 200, one 409). Statistics (phase 7) read the event times from these lists.
- Protocol numbers come from a `Counter` row (`26` + 7 digits), not a Postgres sequence: the local `prisma dev` database shares one session between schemas, and a sequence name would be resolved in the wrong schema.
- **An SOS is never refused for a missing detail.** An unknown reason becomes "Digər", a missing hospital the nearest active one of that provider; no location gives "Məkan paylaşılmır" and no ETA. A location outside the service area is accepted for an SOS (a dispatcher's address change outside it is 400, as in the mock).
- The citizen never gets the staff's internal `notes` (`GET /calls/mine` and every citizen response send `notes: []`). The `calls` bus message carries the full call; phase 5 must filter it per role.
- Family replies: sent by the linked citizen themselves (stored under the owner's member id, which the owner's app shows), or by the owner for one of their accepted members (the frontend's demo card). Only for the owner's own open SOS, and only one of the three replies. The linked citizen's response leaves out medical data, photo, FIN and chat.
- Emergency contacts hear only about the owner's own SOS for an urgent service (not "for someone else", not a home doctor or transport), matching the frontend's family strip. A closed call stays on their card for an hour. Their map shows the patient only if the owner shares location with that member (`patient: null` otherwise; the contract marks it required, so the frontend should allow null). Without live GPS the crew is drawn at its base, then with the patient, then at the hospital.
- The phone sheet geocodes the address with the built-in street list (street and house number in the chosen district), else the district centre; the mock used a random point. `phoneCallId` is accepted and linked in phase 6.
- A dispatcher cannot see or accept a waiting call of the other desk (404). Another dispatcher's call is 403 for changes, messages and notes.
- Changing the priority requires `severityReason` (API.md), with the dictionary's text "Prioriteti dəyişmək üçün səbəb yazın."; the mock filled in "—". (Phase 5 replaced the priority with the level.)
- Transfer: only to an active (not blocked) dispatcher, and only while the call is open. The previous dispatcher's pending desk change can then apply.

## Remaining work — new route (2026-12-11)

The frontend moved from v0.20 to **v0.22** after phase 4. Found by comparing `openapi.yaml` with the contract types generated in phase 0, and by reading `API.md`, `TODO.md` and `mockApi.js`:

| Change in the frontend | Effect on the backend (already built in phases 2–4) |
| --- | --- |
| **Priority 1–5 is gone; the level is only Qırmızı / Sadə** (v0.21) | `Reason.priority` removed; `SosCall.severity`, `suggestedSeverity`, `severityConfirmed` → `redFlag`, `suggestedRedFlag`, `levelConfirmed`; PATCH `severity`, `severityReason`, `confirmSeverity` → `redFlag`, `levelReason`, `confirmLevel`; event type `priority` → `level`. Chest pain and breathing are now red types by default |
| **Rating removed** (v0.21) | `POST /calls/:id/rating` and `SosCall.rating` deleted |
| **No hospital choice in a government SOS** (v0.21) | `POST /calls`: `hospitalId` stays `null` for government; the dispatcher picks it at `hosp-selected`. A private service keeps the citizen's clinic |
| **"For someone else" address note** (v0.21) | `forOther: { relation, addressNote }` (optional, max 300) |
| **Birth date instead of age in the profile** (v0.21) | `Profile.age` is computed and may be `null`; `birthDate` may be `null` and an unverified account may set it (`PATCH /profile`, 400 for a future date or over 120 years) |
| **Crew tablet `/ekipaj`, new role `crew`** (v0.22) | New login, call visibility and limited PATCH rules (API.md → "Ekipaj planşeti") |
| Terms checkbox, theme, offline first aid, medication UI | Frontend only, nothing to do |

### Phase 5 — Catch up with frontend v0.22 ✅
- [x] Regenerate `src/contract/openapi.d.ts` (`npm run contract:types`)
- [x] Level instead of priority: migration `phase5_level` drops `Reason.priority` and the call's `severity` columns, adds `suggestedRedFlag` and `levelConfirmed` (existing rows keep their suggestion and confirmation); `assessLevel` port (red = red type or a danger word in the note; medical conditions no longer count); `reason` text "… · nümunə triaj qaydası"; PATCH `redFlag` + `levelReason` (400 "Dərəcəni dəyişmək üçün səbəb yazın."), `confirmLevel`; `on-way` confirms the level; event `level` with "Dərəcə dəyişdirildi: {from} → {to}. Səbəb: {reason}" / "Dərəcə təsdiqləndi: {level}"; audit target "(qırmızı, vətəndaş tətbiqində)"
- [x] Seed: red types from the new `triageRules.js` list (adds `chest`, `breath`, `heartpain`); the demo calls get the new fields
- [x] Rating removed (route, column, seed, tests)
- [x] `POST /calls`: government → `hospitalId: null`; private → the chosen clinic or the nearest one; `forOther.addressNote` (trimmed, cut to 300, empty → null)
- [x] Profile: `age` and `birthDate` nullable, `verified` null for an unverified account; `PATCH /profile { birthDate }` only for an unverified account (400 "Doğum tarixi düzgün deyil." for an impossible or future date or over 120 years)
- [x] Tests: 152 in total; contract check: 124 responses match the new `openapi.yaml`

Decisions made in phase 5:
- **Existing data is migrated, not reset.** Old calls keep the red flag their triage gave at the time (a chest-pain call from before stays Sadə unless a dispatcher changes it). Built-in "Sinə ağrısı" and "Nəfəs darlığı" become red only if a manager never edited them. A second migration (`phase5_level_events`) turns old `priority` timeline events into `level` events: a confirmation gets the new text with the call's level; a manual 1–5 change keeps its old text and numbers, because it has no honest red/plain equivalent.
- The level change is a change only when `redFlag` differs from the current one; sending the same level needs no reason and adds no event (as in the mock).
- A private SOS keeps the requested hospital only if it is an active clinic of that provider; otherwise the nearest active one. The "call sent" notification body is "{service}." without a hospital, "{service}, {hospital}." with one.
- Sign-up still always verifies the identity, so an unverified account cannot be made through the API yet; the columns (`birthDate`, `verifiedVia`, `verifiedAt`) are nullable so that it can, and `PATCH /profile` already follows the contract for it. `age` is computed from `birthDate` everywhere (null when there is none).

### Phase 6 — Crew tablet (`role: crew`) ✅
- [x] Role `crew`: one account per vehicle (a `User` with `login` = unit code and `unitId` → `Ambulance`, migration `phase6_crew`), so sessions, password hashing and blocking are reused
- [x] `POST /auth/login { identifier: "TTY-07", password, role: "crew" }` → `{ token, user: { id, role: "crew", unitId, name, phone, provider, service } }`; no SMS code; 401 "Ekipaj kodu və ya şifrə yanlışdır."; vehicle in service → 403 "Bu ekipaj hazırda xətdə deyil (təmirdə). Dispetçerə müraciət edin."
- [x] `GET /calls` for crew: only its own unit's calls in `on-way … transporting`, plus the ones it was sent to that closed in the last 24 hours
- [x] `PATCH /calls/:id` for crew: only `{ status, outcome? }` and only the tablet steps; another unit's call → 403 "Bu çağırış sizin ekipaja aid deyil."; anything else → 409; `actor` = unit code; same citizen and family notifications
- [x] Admin: `POST /admin/ambulances/:id/tablet-password → { ambulance, tempPassword }` (creates the tablet account on first use, signs the tablet out, audited "Planşet şifrəsi verildi"). **Not in the contract yet**: to propose to the frontend
- [x] Seed: a tablet account for every vehicle, password `demo1234` (as the frontend's demo)
- [x] Tests: 162 in total (10 for the tablet); contract check: 135 responses match `openapi.yaml`

Decisions made in phase 6:
- The login response's `user` also has `phone` (the vehicle's; the contract's User requires it) and `provider` / `service` (API.md and the mock send them, `openapi.yaml`'s User does not list them yet: the contract check warns about them).
- A tablet's 24-hour list uses the closing time from the timeline, and only calls that had an `on-way` step (so a call cancelled before the crew left is not shown), as in the mock's `canSee`.
- Order of checks on `PATCH`: unknown call 404, another vehicle's call 403, then any field other than `status` / `outcome` or a step that is not a tablet button 409. A refusal stays with the dispatcher, as API.md says.
- The tablet cannot change its own password (403): one account is shared by everyone on the vehicle, so only the admin sets it. A vehicle sent to service keeps its signed-in tablet (the mock only checks at sign-in); the admin can end it with a new password.
- Unit codes and staff service IDs share the `login` namespace: a new vehicle may not take a staff ID as its code (409 `code_is_login`, new text "Bu kod işçi hesabının xidməti ID-sidir. Başqa kod seçin.").
- Tokens accept every role of the contract (the token check had its own list of four roles).
- Tablet messages to the citizen and live GPS (`POST /crew/location`) are "future" in API.md: not built.

### Phase 7 — Real time (WebSocket)
- [x] `/ws?token=` with channels `calls`, `notifications`, `family`, `phone`, `staff`, `reasons`, `units`; reconnect-friendly (the frontend retries every 3 s) — `src/realtime/ws.ts`
- [x] Fan-out: manager all calls; dispatcher own + own desk's pending (also when someone else takes it, so it leaves the queue); citizen own calls without `notes`; **crew only its own unit's calls**; per-user messages by `userIds`
- [x] Real-clock map (`domain/tracking.ts`, `realtime/tracker.ts`): the ETA of a crew on the way counts down from its "on-way" event; crews move base → incident → hospital in a straight line at the ETA speed; `GET /ambulances` returns the current position; `unit.updated` every `TRACK_INTERVAL_MS` (15 s) for crews on the road
- [x] Family map: `FamilyLink.call.unit` moves by the same clock (only when the owner shares the location with that contact); the tracker re-sends `link.updated` (no notification) so the crew moves live on the family card
- [x] Calls carry `x`/`y` again, derived from lat/lng (`geo.ts → toXY`, never stored): the dispatcher's case panel shows its mini map and "Xəritədə seç" only when `call.x` is set (`CasePanel.jsx`). CONTRACT.md says not to send x/y; the frontend still needs it, so this follows the frontend until it checks lat/lng there
- [ ] `units`: `unit.updated` when a crew becomes busy or free (from calls/service.ts)
- [ ] The frontend does not listen to `units` yet (`httpApi.js` has no handler), so crew markers move only when the list is reloaded; the ETA updates live through `calls`
- [ ] Revoked sessions: an open socket stays open until it drops

### Phase 8 — Phone desk and team
- [ ] Simulated telephony: ringing → answer / reject (forward to another ready phone dispatcher, 409 if none) / missed after 45 s; hold, end, dial-back (link to the open call), outcome (`repeat` writes "Təkrar zəng" to the call)
- [ ] Caller matching: `registered`, `repeat` (open call), 30-day `history`; `phoneCallId` from the call sheet links the call
- [ ] Presence (`PUT /staff/me/presence`), `GET /team` with today's stats, `PUT /team/:id/desk` (`pendingDesk` already works since phase 4)

### Phase 9 — Jobs and dev simulators
- [ ] Medication reminders at each dose time, "Müalicə bitir" the day before `end`
- [ ] Dev-only (DEV_TOOLS), replacing the frontend's config switches: `crewSimMs` (units without a tablet move on their own), `crewDemoMs` (a demo call for an idle tablet; the demo dispatcher answers its hospital request), `demoFlowMs` (citizen demo), `simulateMs` (demo SOS), `phoneSimMs` (demo phone calls); demo invite codes TTY-5512 / TTY-7340 approve themselves and Leyla's demo SOS runs through every stage; the first accepted family member answers "Yoldayam"

### Phase 10 — Integration
- [ ] Run the frontend with `VITE_API_MODE=http` and walk every screen: citizen, phone desk, app desk, manager, admin, crew tablet (`/ekipaj`)
- [ ] Full contract check against `openapi.yaml`; README demo accounts table with the crew login

## Later (advanced, not in core)
SIMA login and registration · AI features · voice and file uploads (`POST /uploads`, multipart) · Web Push (VAPID, `POST /push/subscriptions`) · real SMS provider · real telephony (SIP / WebRTC) and call recordings (`GET /phone/calls/:id/recording`) · crew tablet extras the frontend lists as future: GPS (`POST /crew/location` every 10–15 s, live unit position for dispatchers and family), messages from the tablet, the refusal sheet on the tablet · `GET /stats` (optional; the frontend computes stats from `/calls`) · real geocoding (Nominatim / Google) · real ID registry · Redis for multi-instance WebSocket · shared `packages/shared` (types, triage, statuses) for web and mobile, which needs frontend changes.

## Texts the frontend dictionary does not have yet
The server sends these Azerbaijani texts; until `frontend/src/core/i18n/en.js` and `ru.js` get them, they show in Azerbaijani in every language. Full list with context: `src/lib/texts.ts` (marked `NEW`).
- Phase 0: `Tapılmadı.` · `Bu əməliyyat üçün icazəniz yoxdur.` · `Çox sayda cəhd edildi. Bir neçə dəqiqədən sonra yenidən yoxlayın.`
- Phase 6: `Bu kod işçi hesabının xidməti ID-sidir. Başqa kod seçin.` · audit action `Planşet şifrəsi verildi` (the tablet password screen is not in the frontend yet)
- Phase 5: none. The "call sent" body without a hospital, `{service}.`, is a mock text too.
- Phase 4: no new error texts. Two mock notification texts are not in the dictionary: `{service}, {hospital}.` (body of "Çağırış göndərildi") and `{name}: {reply}` (title of a family reply).
- Phase 3: `Telefon nömrəsi hesabın girişidir və burada dəyişdirilmir.` · `Qan qrupunu siyahıdan seçin.` · `Şəkil JPEG, PNG və ya WebP formatında, 1 MB-dan kiçik olmalıdır.` · `Tibbi qeydləri yalnız xəstəxana əlavə edir.` · `Ailə üzvü tapılmadı.` · `Ən çox 10 ailə üzvü əlavə etmək olar.` · `Bu kodla hələ heç kim müraciət göndərməyib.` · notification `{name} ailə dəvətinizə qoşulmaq istəyir` / `Ailə bölməsində təsdiqləyin.` (to the owner when someone joins their code) · audit action `Tibbi qeyd əlavə edildi`
- Phase 2: `Ekipaj kodunu düzgün yazın, məsələn: TTY-30.` · `Bu briqada tipində belə xidmət yoxdur.` · `Briqadanın tipini və tərkibini yazın.` · audit action `Çağırış növü dəyişdi` (the mock logs it; the dictionary has no entry)
- Phase 1: `Telefon nömrəsi və ya şifrə yanlışdır.` · `Kodun vaxtı bitib. Yeni kod istəyin.` · `Bu FİN ilə şəxs reyestrdə tapılmadı.` · `Telefon nömrəsi təsdiqlənməyib. Kodu yenidən istəyin.` · `Bu nömrə ilə hesab artıq var. Daxil olun və ya şifrəni bərpa edin.` · `Bu şəxsiyyət vəsiqəsi ilə hesab artıq var. Daxil olun və ya şifrəni bərpa edin.` · `Şifrə ən azı 8 simvoldan ibarət olmalıdır.` · `SİMA ilə giriş hələ qoşulmayıb. Telefon nömrəsi və şifrə ilə daxil olun.` · `Müdir tapılmadı.`

## Open questions (from frontend TODO / CONTRACT)
- Which triage protocol 103 uses (MPDS, CBD, internal) and who approves the rules.
- OTP: SMS provider (codes are logged for now; lifetime 5 min, 5 attempts, as implemented).
- Registry dates: keep `dd.MM.yyyy` text or move to ISO (frontend change is small).
- Help → support form has no endpoint yet (the receipt number is made in the browser).
