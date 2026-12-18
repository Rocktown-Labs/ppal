# ParlayPal

<div align="center">
  <h3>Sports tracking, ticket history, and community in one place</h3>
  <p>Follow sporting events, organize tracked tickets, and review how your activity settles over time across web and mobile.</p>
</div>

[myparlaypal.com](https://myparlaypal.com)

---

## 1. Product Overview

**ParlayPal** is a sports tracking and community application with web, API, and Expo mobile workspaces. The platform brings together event data, ticket records, notifications, user billing, and community features. A shared event polling service consumes SportsAPI Pro V2 data, while deterministic settlement logic updates tracked outcomes from the same event source.

The repository is designed for a Cloudflare edge deployment: the web application and Hono API use PlanetScale Postgres through Hyperdrive for runtime data, private R2 objects for uploads, and Cloudflare Queues for asynchronous work.

## 2. System Architecture

```text
Web (TanStack Start)         Mobile (Expo / React Native)
             └──────────────────┬──────────────────┘
                                │
                         Hono API Worker
                                │
           ┌────────────────────┼───────────────────┐
           ▼                    ▼                   ▼
      Postgres/Hyperdrive   Private R2          Queues + DLQ
       Drizzle ORM       verified uploads    async processing
                                │
                                ▼
                     SportsAPI Pro V2 polling
                       and ticket settlement
```

| Layer | Technologies |
| --- | --- |
| Web | React, TanStack Start, TanStack Router |
| Native | Expo / React Native |
| API | Hono on Cloudflare Workers |
| Database | PlanetScale Postgres through Cloudflare Hyperdrive, Drizzle ORM, and forward-only migrations |
| Authentication | Better Auth |
| Billing | Stripe through Better Auth and RevenueCat entitlement webhooks |
| File storage | Private Cloudflare R2 objects with SHA-256 verification |
| Background work | Cloudflare Queues and dead-letter queues |
| Sports data | SportsAPI Pro V2 demand-driven schedules, lineups, and shared event polling |
| Workspace | Bun and Turborepo |

## 3. Product Capabilities

### Sports tracking

- Follow event activity through shared sports-data polling.
- Record and review sports tickets in the web and mobile experiences.
- Settle tracked outcomes deterministically from the event data pipeline.
- Use analytics and operational tools to support event ingestion and ongoing service health.

### Community and account experience

- Explore community surfaces and user profiles.
- Use notifications and account features across the web and native app.
- Opt in to browser push notifications from Dashboard → Settings.
- Keep subscriptions and entitlements synchronized through Better Auth, Stripe, and RevenueCat webhook paths.

### Uploads and asynchronous work

- Store uploads as private R2 objects.
- Verify upload integrity with SHA-256 checks.
- Process queued work outside the request path and route failed messages to dead-letter queues.

### Billing

The subscription catalog is managed from the administration area. Stripe product and price synchronization uses stable lookup keys so product pricing does not need to be embedded in the client. RevenueCat webhook processing is associated with the Better Auth user ID; anonymous RevenueCat identifiers are not trusted for server entitlements.

## 4. Monorepo Structure

```text
ppal/
├── apps/
│   ├── web/                 # Web app, dashboard, community, and sports pages
│   ├── server/              # Hono API, event services, and Durable Objects
│   └── native/              # Expo / React Native app
├── packages/
│   ├── config/              # Shared TypeScript configuration
│   ├── api/                 # Shared API contracts
│   ├── auth/                # Better Auth setup
│   ├── contracts/           # Shared domain contracts
│   ├── db/                  # Postgres schema, migrations, and credential-column encryption
│   ├── domain/              # Shared tracking domain logic
│   ├── env/                 # Runtime environment validation
│   ├── infra/               # Alchemy Cloudflare resources
│   └── ui/                  # Shared UI components and styles
└── evals/                   # Extraction evaluation utilities
```

## 5. Local Development

### Prerequisites

- Bun 1.3.10
- Cloudflare / Alchemy credentials when deploying or working against remote services
- Xcode or Android Studio for local native builds

For real-ticket testing, both clients must use the same API and database. Copy the environment examples:

```bash
bun install
cp apps/server/.env.example apps/server/.dev.vars
cp apps/web/.env.example apps/web/.env
cp apps/native/.env.example apps/native/.env
```

In `apps/server/.dev.vars`, configure a **dedicated test Postgres** `DATABASE_URL`, `BETTER_AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, `OPERATIONS_API_TOKEN`, and `SPORTSAPI_PRO_API_KEY`. Match `SPORTSAPI_PRO_DAILY_QUOTA` and `SPORTSAPI_PRO_QPS` to the SportsAPI Pro plan. The defaults (`100` requests/day, `2` QPS) are local safety caps. Live polls are deduplicated per event, but a busy NFL/NBA Sunday at the 5-minute Pro cadence still needs the plan's real daily limit or live updates pause at the cap. Never put provider keys or database passwords in client environment variables.

Start your Postgres database, then:

```bash
bun run dev:test
```

This applies Postgres migrations, starts web + API + Expo, supplies the same API target to both clients, and triggers the local scheduled handler every 10 seconds. Without the scheduler, local event polling and stale-upload recovery do not run automatically. Web is at **http://127.0.0.1:3001**, API at **http://127.0.0.1:3000**. Use email/password with a real test account; the mobile demo account uses fixtures and cannot upload tickets.

For a physical phone on your LAN:

```bash
PPAL_MOBILE_API_URL=http://YOUR_COMPUTER_LAN_IP:3000 bun run dev:test
```

For the Android emulator, use `http://10.0.2.2:3000` instead. iOS Simulator can use the default `127.0.0.1`. The local API listens on all interfaces so your phone can reach it. Restart Expo after changing its API target. For web + API only, use `bun run dev:test --web-only`.

Extraction uses the **Cloudflare Workers AI binding** (Gemma and Clef, plus PDF conversion); Wrangler needs Cloudflare authentication for those remote AI calls. A missing Gemini key is unrelated to the current extractor. `wrangler login` is appropriate here because this existing project has a `wrangler.jsonc`.

Plain `bun run dev` starts web + API without migration or scheduler setup. Export `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` with the test database URL first. `bun run dev:native` starts Expo alone using `apps/native/.env`. The web development proxy forwards `/api` to the local API to keep session cookies first-party.

Postgres migrations live in `packages/db/src/pg-migrations`. After schema edits, use `bun run db:generate`; apply them with `DATABASE_URL=... bun run db:migrate`. The old `src/migrations` directory contains legacy SQLite migrations and is not used by the current backend.

### Real-ticket smoke test

1. Sign in to web and mobile using the same test account.
2. On web, upload a team moneyline/spread screenshot. Review the extracted selections, confirm, and verify that mobile shows the same ticket.
3. On mobile, select a player-prop screenshot or PDF. Check the actual extracted player, operator, and target; correct catalog matches if needed, then save and confirm.
4. If pregame lineups are unavailable, keep the ticket in review and use **Retry provider matching** later. Missing data stays unresolved; the app does not invent a player/event match or a zero statistic.
5. With the scheduler running, verify a provider observation updates both clients and a finished game settles the ticket. The default account cap is 100 upstream requests/day; raising it requires a matching provider plan.
6. Try an unsupported file, a failed upload, and a failed review save. Errors should preserve the selected file or draft and allow a retry without creating duplicate tickets.

Fixture verification (`bun run test`) covers provider shapes, pregame players without statistics, player/event associations, dates, ambiguity, and settlement rules. It does not prove the validity of a live API key or guarantee roster coverage for every sport/market.

For the full API lifecycle against an isolated, migrated local Postgres database:

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/parlaypal_test bun run test:integration
```

This runs real upload/review/confirmation routes and SQL with in-memory R2/queue/AI/provider fixtures, including one shared provider poll and settlement for team and player tickets. Use an empty test database; the suite seeds the sports catalog and removes its test user and events.

## 6. Useful Commands

| Command | Purpose |
| --- | --- |
| `bun run dev:test` | Migrate the test database; start web, API, mobile, and local scheduler |
| `bun run dev` | Start web + API with manually configured bindings |
| `bun run dev:web` / `bun run dev:server` | Start one web or server workspace |
| `bun run dev:native` | Start the Expo app |
| `bun run build` | Build configured workspaces |
| `bun run check-types` | Type-check workspaces |
| `bun run check` | Run Ultracite checks |
| `bun test` | Run domain, server, and web unit tests |
| `bun run db:migrate` | Apply Postgres migrations to `DATABASE_URL` |
| `bun run deploy` | Deploy the selected Alchemy stage |
| `bun run destroy` | Destroy the selected Alchemy stage |

## 7. Deployment & Configuration

Alchemy provisions the web app and Hono Worker, Hyperdrive, R2, Queues, Analytics Engine, and related Cloudflare resources. Set up local Cloudflare authentication with `cd packages/infra && bun alchemy profile edit --add Cloudflare`; Alchemy stores the credential in its local profile. For local Alchemy deployment, copy `packages/infra/.env.example` to `packages/infra/.env` and never commit it.

GitHub Actions keeps preview and production secrets in separate GitHub Environments. Production deploys require the configured workflow dispatch and environment approval. The workflow runs Postgres migrations before deployment. Configure `DATABASE_URL` and `SPORTSAPI_PRO_API_KEY` in the selected GitHub Environment, plus the required auth/encryption secrets. Configure provider limits using the `SPORTSAPI_PRO_DAILY_QUOTA` and `SPORTSAPI_PRO_QPS` environment variables, set to the paid plan's daily request limit and QPS rather than the development defaults of 100 and 2. Stripe checkout also needs `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (endpoint `https://api.myparlaypal.com/api/auth/stripe/webhook`), and the Pro (`$12.99` / `$99.99`) and Creator (`$24.99` / `$199`) price IDs. Production uses `myparlaypal.com` for the TanStack app and `api.myparlaypal.com` for the Hono Worker; pull request previews use `pr-<number>.myparlaypal.com` and `api-pr-<number>.myparlaypal.com`.

Scope the Cloudflare deployment token to the target account and the `myparlaypal.com` zone. Grant only the edit/read permissions needed for Workers Scripts, Hyperdrive, R2, Queues, Analytics Engine, and Workers Routes. The workflow pins the zone ID (`f982a1aacdf38eb2657092788c32d113`); `CLOUDFLARE_ZONE_ID` can override the repository variable if the zone changes. An R2 S3 access key is not a Cloudflare API token.

Browser push is opt-in from Dashboard → Settings. Add `WEB_PUSH_VAPID_PRIVATE_KEY` as a secret and `WEB_PUSH_VAPID_PUBLIC_KEY` as an environment variable in both the `preview` and `production` environments. Generate the key pair locally with:

```bash
bun -e 'import { generateVapidKeys } from "@mmmike/web-push/vapid"; console.log(await generateVapidKeys())'
```

The public key is returned to authenticated browsers; the private key stays server-side. Configure the production provider webhooks after deployment:

- Stripe: `https://api.myparlaypal.com/api/auth/stripe/webhook`
- RevenueCat: `https://api.myparlaypal.com/api/v1/webhooks/revenuecat`

Use the Better Auth user ID as RevenueCat's App User ID; anonymous IDs are not trusted for server entitlements. The Stripe catalog is managed from Dashboard → Admin → Stripe catalog. Keep the Stripe API secret and webhook signing secret in the production Worker environment.

## 8. Security & Quality

The API uses secure, HTTP-only, SameSite cookies and validates cross-site unsafe requests. Uploads remain private and are checked before processing. Keep database, billing, webhook, and provider credentials in environment stores.

Run the repository checks before proposing changes:

```bash
bun run check
bun run check-types
bun test packages/domain apps/server/tests
bun run build
```

## 9. UI Customization and Git Hooks

Web apps share shadcn/ui primitives through `packages/ui`. Edit tokens in `packages/ui/src/styles/globals.css`, shared primitives in `packages/ui/src/components/`, and aliases in `packages/ui/components.json` and `apps/web/components.json`. Add shared components from the repository root with `npx shadcn@latest add accordion dialog popover sheet table -c packages/ui`. Initialize Git hooks with `bun run prepare`.

<div align="center">
  <sub>Built to make sports activity easier to follow and review.</sub>
</div>
