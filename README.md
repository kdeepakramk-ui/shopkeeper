# Shop Keeper

Shop Keeper is a cross-platform business networking and software-integration
foundation. It is designed to connect businesses and their existing systems,
not to replace them with a traditional billing or inventory application.

Phase 1 established the monorepo, Expo client, NestJS API, Tauri desktop shell,
shared-package boundaries, local infrastructure, and architecture
documentation. Phase 2 adds verified accounts, revocable sessions, and
organization profiles and memberships. Phase 3 adds an opt-in business
directory, organization connections, and connection-scoped announcements.
Phase 4 adds versioned canonical document exchange (`invoice`, `purchase_order`,
`quotation`, `receipt`, `credit_note`), connection-scoped delivery,
acknowledgements/rejections, idempotency keys, and document event history.
This is an early foundation, not a production-ready business platform.

## Architecture

- `apps/client`: Expo Router app for Android, iOS, and web.
- `apps/desktop`: Tauri 2 shell that loads the shared client web build.
- `apps/server`: modular NestJS REST API and PostgreSQL connection foundation.
- `apps/workers`: reserved for future background processors.
- `packages/*`: shared types, validation, API client, domain contracts, UI, and
  TypeScript configuration.
- `infrastructure`: local Docker services, database setup, and deployment notes.
- `docs`: architecture overview, API conventions, database guidance, security,
  roadmap, and architecture decision records.

The server is authoritative for shared business and transaction data. Mobile
and desktop offline persistence will be introduced in a later phase; local
copies must not become authorities for shared financial operations.

## Prerequisites

- Node.js 20.19 or newer
- Corepack and pnpm 10.24.0
- Docker Desktop (for PostgreSQL and Redis)
- Rust toolchain and platform build prerequisites (only to build the Tauri app)

Enable the pinned package manager with Corepack, then install dependencies:

```powershell
corepack enable
corepack prepare pnpm@10.24.0 --activate
pnpm install
Copy-Item .env.example .env
docker compose -f infrastructure/docker/compose.yaml up -d
pnpm --filter @shop-keeper/server db:migrate
```

If `corepack enable` cannot write to Node's installation directory on Windows,
create shims in a user-writable directory and add it to the current terminal's
`PATH`:

```powershell
$pnpmShim = Join-Path $env:LOCALAPPDATA "shop-keeper-corepack"
New-Item -ItemType Directory -Force -Path $pnpmShim | Out-Null
corepack enable --install-directory $pnpmShim
$env:PATH = "$pnpmShim;$env:PATH"
```

For web/client and API development:

```powershell
pnpm dev
```

The Expo client runs on port 8081 and the API on port 3000. You can also run
one workspace at a time:

```powershell
pnpm --filter @shop-keeper/server dev
pnpm --filter @shop-keeper/client dev
```

The API's liveness endpoint is `http://localhost:3000/api/health/live`;
readiness also checks PostgreSQL at
`http://localhost:3000/api/health/ready`.

Before starting the API, set `AUTH_ACCESS_TOKEN_SECRET` in `.env` to a
cryptographically random value of at least 32 bytes. Generate one with:

```powershell
node -p "require('node:crypto').randomBytes(32).toString('base64url')"
```

Set the `MAIL_SMTP_*` values and `SHOP_KEEPER_WEB_URL` to enable registration
verification and password recovery. Email delivery is required for account
registration; email endpoints fail closed if SMTP is not configured. Set
`API_CORS_ORIGINS` to the exact origins of your client deployments. In
production, host the web client and API on the same site (for example,
`app.example.com` and `api.example.com`) so the strict refresh cookie is sent.
For the web build, set `EXPO_PUBLIC_API_URL` in the build environment to the
public API origin. For Android/iOS development, use a LAN-reachable API URL
instead of `localhost`.

To run checks:

```powershell
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

To start the desktop shell in development, first start the client dev server,
then run `pnpm --filter @shop-keeper/desktop tauri dev`. Building desktop
installers requires the Rust toolchain and platform-specific dependencies.

## Environment

Copy `.env.example` to `.env`. The example database credentials are strictly
for local Docker development. Never commit `.env`, ship development secrets,
or expose server-only credentials through `EXPO_PUBLIC_*` variables. The
integration encryption key is deliberately unset until credential encryption
is implemented and reviewed.

## Current implementation boundaries

Included: workspace wiring, Expo screens, API health endpoints, a managed
PostgreSQL connection pool, versioned schema migrations, account registration
and email verification, password login/reset, revocable sessions, organization
profile editing and member management, opt-in business discovery, owner/admin
connection requests, shared supplier/customer/partner labels, scoped
announcements, versioned document exchange (drafts, delivery,
acknowledgements/rejections, idempotency, event history), server-side roles,
shared packages, local PostgreSQL/Redis services, and architecture/setup
documentation.

Not included: configured email-provider credentials, MFA flows, invitations
to unregistered users, organization ownership transfer, object-storage
attachment uploads, real provider connectors, message delivery, background jobs,
offline sync, or transaction processing. The per-process rate limiter, database
migrations, and Phase 2–4 features still need production operational/security
review before real business data is used.

See [the roadmap](docs/architecture/roadmap.md) and [the architecture
overview](docs/architecture/overview.md) for the next steps and known risks.
