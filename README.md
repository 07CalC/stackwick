# Stackwick

An open-source backend you deploy to your own Cloudflare account.

**Status** · Early v0.2 scaffold with a Worker, D1 bootstrap, readiness, admin accounts and sessions, base and auth collection creation, schema snapshots, additive collection edits, unified collection record CRUD, compiled collection API rules for all five record operations, and a same-origin operator dashboard. Ordinary accounts can sign in, read their own record, and log out. This is a proof of concept for development use.

The v0.1 design puts a collection API and a same-origin operator dashboard behind one Cloudflare Worker and one D1 database. Operators own the deployment. The standalone backend provides its own project tools, which the optional CLI uses.

## Features

- **Collections.** Base collections store application data. Auth collections store accounts and support email/password login, `me`, and server-side logout. Every collection has a typed schema and, including the system `__admins` collection, is addressed through the same collection API for list, view, create, update, and delete.
- **Administration.** Accounts in the system auth collection `__admins` have superuser access. Admins manage collection records, create accounts and other admins, and inspect and revoke sessions. Admin records use the same collection record routes and live-admin-session requirement as any other collection, with superuser invariants applied by the Worker. The dashboard uses the same API as other clients and only keeps its session token in memory.
- **Schema changes.** Admins can create collections, add nullable fields, and add indexes through the API. Saving validates and applies the changes in one request. A version 2 JSON snapshot of application collection definitions can be exported and applied to another instance. Snapshots include fields, indexes, and visibility, but not records, accounts, or API rules.
- **API rules.** Application collections have source rules for list, view, create, update, and delete. Rules compile to parameterized SQL when saved; unset rules require a live admin session, and live superusers bypass application rules. A rule-hidden mutation returns `404`. System collection definitions remain read-only.
- **Operator dashboard.** `/_/` serves a compact developer console for signing in, browsing and editing records, editing schema fields and indexes, creating collections, setting API rules with compiler diagnostics, and importing or exporting schema snapshots.

## Run locally

Use Node.js `24.18.0` and Bun `1.3.14`.

```sh
bun install --frozen-lockfile
bun run db:migrate:local
bun run dev
```

`GET http://localhost:8787/api/health` returns `200` with `{"status":"ok"}` whenever the Worker can serve requests. `GET http://localhost:8787/ready` returns `200` with `{"ready":true}` after the bootstrap migrations and `503` with `{"ready":false}` if the required schema is missing or D1 is unavailable. Run `bun run db:migrate:local` again to upgrade an existing local database. Run `bun run test` for the local Worker tests or `bun run check` for formatting, lint, strict TypeScript, tests, and the dry-run Worker build.

## Operator dashboard

`bun run dev` builds the React/Vite dashboard into `dashboard/build/` and serves it from the Worker at `/_/`. Sign in with an existing admin account; the bearer token stays in React memory and is sent only to the same-origin HTTP API. The dashboard is organized by collection, with Records, Schema, and API rules sections. It also creates collections and imports or exports schema snapshots. Server validation and authorization remain authoritative. The [HTTP API](docs/contracts.md) is unchanged for other clients. See the [dashboard design direction](docs/dashboard-design.md).

## Cloudflare deployment

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/stackwick/stackwick)

The button targets the backend repository and is pending a clean-account smoke test. In the Cloudflare setup screen, verify the selected account and D1 database before authorizing the build. For manual deployment, see [Contributing](/CONTRIBUTING.md#manual-cloudflare-target).

## Admin accounts

Admin records use the same `/api/collections/__admins/records` routes and live-admin-session requirement as every other collection. There is no collection-specific signup path; the first-admin bootstrap rule is not yet enforced. Migrations and the rules seed do not create an admin account.

Sign in at `POST /api/collections/__admins/auth-with-password` with an admin email and password. Use the returned session token as the bearer token to create another admin at `POST /api/collections/__admins/records` with `name`, `email`, and `password` in the body. Admin records are listed, viewed, updated, and deleted through the same `/api/collections/__admins/records` routes as any other collection.

To read the signed-in admin's record, including their name, send `GET /api/collections/__admins/auth/me` with the current bearer token.

To sign out, send `POST /api/collections/__admins/auth/logout` with the current bearer token. A `204` response confirms the Worker has revoked that session.

## Project docs

- [v0.1 product scope and release gates](docs/v0.1.md)
- [Architecture and dependency boundaries](docs/architecture.md)
- [Collection, auth, and migration contracts](docs/contracts.md)
- [API rules compiler specification](docs/api-rules.md)
- [Dashboard design direction](docs/dashboard-design.md)
- [v0.2 release notes](docs/v0.2.md)
- [Contributing and verification](CONTRIBUTING.md)
- [Instructions for coding agents](AGENTS.md)
