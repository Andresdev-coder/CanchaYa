# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

CanchaYa: court bookings (football, volleyball, tennis) for establishments in Yopal, Colombia. Each establishment gets a public booking page, an agenda for its team, and court/price configuration. Multi-tenant SaaS.

**Language:** code identifiers are English; comments, user-facing messages (API errors included), READMEs and commit messages are Spanish. Commits use conventional prefixes with a Spanish description, e.g. `feat(web): ...`, `fix(web): ...`, `chore(web): ...`.

Two independent pnpm projects, no root workspace: `api/` and `web/`. Run commands from inside each. Requires Node 24, pnpm 12, Docker.

## Commands

```bash
docker compose up -d          # PostgreSQL 16 on port 5434; also creates the canchaya_test DB
```

API (`api/`):

```bash
pnpm dev                      # tsx watch, http://localhost:3000 (reads .env)
pnpm typecheck                # tsc --noEmit
pnpm build                    # esbuild bundle -> dist/server.js
pnpm test:db                  # apply migrations to canchaya_test (uses .env.test) — run after any new migration
pnpm test                     # vitest run (all tests)
pnpm vitest run tests/slots.test.ts        # single file
pnpm vitest run -t "nombre de la prueba"   # single test by name
pnpm prisma generate          # client is generated into src/generated/prisma (gitignored)
pnpm prisma migrate dev --name <nombre>
```

Web (`web/`):

```bash
pnpm start                    # ng serve, http://localhost:4200 (expects API at :3000)
pnpm exec ng test --watch=false            # all tests (Vitest via Angular builder)
pnpm exec ng test --watch=false --include src/app/owner/team.spec.ts   # single spec
pnpm build                    # SSR build to dist/web; run with node dist/web/server/server.mjs
```

CI (`.github/workflows/ci.yml`) runs for api: `prisma generate`, `migrate deploy`, `tsc --noEmit`, `build`, `test`; for web: `ng test --watch=false`, `ng build`.

**Pin Prisma to 7.10.0** (`prisma`, `@prisma/client`, `@prisma/adapter-pg`): npm `latest` may point to a Prisma 8 release candidate with a different CLI.

## API architecture (Express 5 + Prisma 7 + Zod 4)

- `src/app.ts` exports `createApp(options)` and a default `app`; `server.ts` only listens. Tests import `app` directly via supertest.
- Modules under `src/modules/<name>/` follow `*.routes.ts` (parse input with Zod schemas from `*.schemas.ts`, call service) → `*.service.ts` (Prisma). Express 5 forwards thrown/rejected errors, so handlers just `throw`.
- Errors: throw `AppError(status, mensaje)` from `middlewares/errorHandler.ts`. `ZodError` → 400 with `errors[]` of `{field, message}`.
- Auth: `authenticate` verifies the JWT **and** re-reads the user from the DB (inactive users and tokens issued before `passwordChangedAt` are rejected). The token comes from the httpOnly cookie `__Host-canchaya_sesion` (set on login/register/recover/change-password, `utils/sessionCookie.ts`) or a `Bearer` header (tests use Bearer). Cookie-authenticated non-GET requests must carry `X-CanchaYa: 1` (CSRF guard). `requireRole("OWNER")` guards configuration endpoints; `STAFF` can operate the agenda. Every query must be scoped by `req.user!.establishmentId`.
- `modules/public` is the unauthenticated surface (establishment page by slug, availability, online booking, player's private link by token) and is rate-limited.
- Rate limits (`middlewares/rateLimit.ts`): per-IP limits only activate when `TRUST_PROXY` is set; disabled in tests (`NODE_ENV=test`) and with `RATE_LIMIT_OFF=true`. `/_debug/ip` with `IP_DEBUG_TOKEN` exists to measure proxy hops. Env is validated by `config/env.schema.ts`.
- Tunable business limits live in `config/booking.ts` (hold hours for PENDING bookings, max advance days, max active bookings per phone) and `config/team.ts`.
- SaaS billing (`modules/billing`, `config/billing.ts`, `config/mercadopago.ts`): 30-day trial (`Establishment.trialEndsAt`), monthly Mercado Pago subscription (preapproval) whose first charge is at the end of the trial; each approved charge extends `paidUntil` one month. State is computed, not stored (`billing/access.ts`): TRIAL / ACTIVE / GRACE (5 days) / PAUSED. PAUSED only blocks new **online** bookings; the agenda and manual bookings keep working. `POST /billing/webhook` checks the `x-signature` HMAC and then re-fetches the preapproval/charge from Mercado Pago — never trust the webhook body. `modules/admin` (`/app/admin`) is for emails in `PLATFORM_ADMIN_EMAILS` (others get 404) and records manual payments (Nequi).

### Booking anti-overlap rule (critical)

The database, not the code, prevents double bookings: an `EXCLUDE USING gist` constraint (`Booking_no_overlap`, needs `btree_gist`) on `courtId` + `tstzrange(startsAt, endsAt)` for `PENDING`/`CONFIRMED` rows. Ranges are `[start, end)`. Prisma cannot express it or the `CHECK` constraints; they live in `prisma/sql/booking_rules.sql` and were hand-appended to the init migration. **If `migrate dev` proposes a migration that drops `Booking_no_overlap` or the `btree_gist` extension, do not apply it — warn the user.**

`modules/bookings/reserve.ts` is the single path that creates bookings (online and manual): the server picks the slot and price from `availability.ts`/`slots.ts` (never trusts the client), expires stale PENDING holds inside the transaction, and on a DB conflict translates it to 409.

### Data model decisions (`prisma/schema.prisma`)

- Everything carries `establishmentId`; composite keys force booking/court/customer to belong to the same establishment at DB level.
- Price is copied into the booking at creation. Money is integer pesos. Times are `timestamptz` with establishment timezone (`America/Bogota`, no DST); use helpers in `utils/time.ts`.
- Bookings and payments are never deleted: cancelled/voided for auditing.
- Customers have no account; identified by phone (`utils/phone.ts`).
- Non-overlapping price rules per court are validated in the API, not the DB.

### API tests

- Vitest **always** loads `.env.test` (override). `tests/globalSetup.ts` refuses to run unless the DB name ends in `_test`, then truncates `Establishment` CASCADE.
- Tests are isolated by tenant, not by truncation: use `registerTenant()` from `tests/helpers.ts` for a fresh establishment+owner per test, plus helpers `http`, `ok(res, status)`, `addStaff()`.
- Tests hit a real PostgreSQL (including concurrency tests in `booking-rules.test.ts`), so Docker must be up and `pnpm test:db` applied.

## Web architecture (Angular 22, zoneless, SSR, Tailwind 4)

- Standalone components, signals, `inject()`. Prettier: single quotes, width 100.
- Routes (`app.routes.ts`) are Spanish: `/ingresar`, `/registro`, `/app/{agenda,canchas,equipo,establecimiento,cuenta}` (lazy loaded; `ownerGuard` on config pages), `/r/:token` (player's private booking link), `/:slug` (public booking page, must stay last before `**`).
- Render modes (`app.routes.server.ts`): home prerendered; `/:slug` server-rendered per request (so WhatsApp link previews show the name); auth, `/app/**` and `/r/:token` client-only (personal data). Guard `localStorage` access for SSR.
- `core/api.ts` = public endpoints, `core/owner-api.ts` = private endpoints. In the browser `auth.interceptor.ts` rewrites private calls to same-origin `/api/...` + `X-CanchaYa`; `src/api-proxy.ts` in the SSR server forwards them (only the roots in its `PRIVATE_ROOTS`: add new private modules there) to the API (with `X-Internal-Key` and `X-Client-IP`) so the session cookie is first-party (Safari blocks cross-site cookies between onrender.com subdomains). The SSR server needs `TRUST_PROXY` (3 on Render) so the forwarded client IP is right; shared types in `core/models.ts`; formatting helpers in `core/format.ts`.
- Specs use `TestBed` with `provideHttpClient()` + `provideHttpClientTesting()` and `HttpTestingController`; set the session via `TestBed.inject(AuthService).me.set(...)`.
- Production URLs are in `src/environments/environment.ts`; the SSR server needs `NG_ALLOWED_HOSTS` set to the site domains.

## Deployment

Web and API on Render, database on Neon. `prisma.config.ts` prefers `DIRECT_URL` over `DATABASE_URL` for migrations; `pnpm db:deploy:prod` applies migrations using `.env.production`.

Prisma agent skills are vendored under `api/.claude/skills/` (prisma-cli, prisma-client-api, etc.).
