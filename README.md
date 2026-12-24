# Stackwick

An open-source backend you deploy to your own Cloudflare account.

**Status** · Early v0.1 scaffold with a Worker, D1 bootstrap, readiness, admin accounts and sessions, base and auth collection creation and schema snapshots, additive collection edits, unified collection record CRUD, and auth record provisioning, listing, and lookup by ID. Ordinary accounts can sign in, read their own record, and log out. v0.1 is a proof of concept for development use.

The v0.1 design puts a collection API and a same-origin operator dashboard behind one Cloudflare Worker and one D1 database. Operators own the deployment. The standalone backend provides its own project tools, which the optional CLI uses.

## v0.1 features

- **Collections.** Base collections store application data. Auth collections store accounts and support email/password login, `me`, and server-side logout. Every collection has a typed schema and, including the system `__admins` collection, is addressed through the same collection API for list, view, create, update, and delete.
- **Administration.** Accounts in the system auth collection `__admins` have superuser access. Admins manage collection records, create accounts and other admins, and inspect and revoke sessions. Admin records use the same collection record routes and live-admin-session requirement as any other collection, with superuser invariants applied by the Worker. The dashboard uses the same API as other clients.
- **Schema changes.** Admins can create collections, add nullable fields, and add indexes through the dashboard’s interactive schema view. Saving validates and applies the changes in one request. A JSON snapshot of the collection catalog can be exported and applied to another instance.

## Run locally

Use Node.js `24.18.0` and Bun `1.3.14`.

```sh
bun install --frozen-lockfile
bun run db:migrate:local
bun run dev
```

`GET http://localhost:8787/api/health` returns `200` with `{"status":"ok"}` whenever the Worker can serve requests. `GET http://localhost:8787/ready` returns `200` with `{"ready":true}` after the bootstrap migrations and `503` with `{"ready":false}` if the required schema is missing or D1 is unavailable. Run `bun run db:migrate:local` again to upgrade an existing local database. Run `bun run test` for the local Worker tests or `bun run check` for formatting, lint, strict TypeScript, tests, and the dry-run Worker build.

## Operator dashboard

Open [the local dashboard](http://localhost:8787/_/) after starting the Worker. A deployed instance serves the dashboard at `/_/` on its own origin. Sign in with an existing admin account. The browser holds the bearer session in memory, so a full reload requires sign-in again.

The dashboard supports browsing and creating records, creating base and auth collections, editing collection fields and indexes, and importing and exporting schema snapshots. System collection schemas remain read-only.

The React and TypeScript SPA lives in `dashboard/`. Vite builds its browser assets, and Wrangler packages them with the existing Worker. `bun run dev` performs the initial build. For dashboard edits during local development, run `bun run build:dashboard --watch` in another terminal.

## Cloudflare deployment

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/stackwick/stackwick)

The button targets the backend repository and is pending a clean-account smoke test. In the Cloudflare setup screen, verify the selected account and D1 database before authorizing the build. For manual deployment, see [Contributing](/CONTRIBUTING.md#manual-cloudflare-target).

## Admin accounts

Admin records use the same `/api/collections/__admins/records` routes and live-admin-session requirement as every other collection. There is no collection-specific signup path; the rule for creating the first admin is deferred until collection rules exist. Migrations do not seed an admin account.

Sign in at `POST /api/collections/__admins/auth-with-password` with an admin email and password. Use the returned session token as the bearer token to create another admin at `POST /api/collections/__admins/records` with `name`, `email`, and `password` in the body. Admin records are listed, viewed, updated, and deleted through the same `/api/collections/__admins/records` routes as any other collection.

To read the signed-in admin's record, including their name, send `GET /api/collections/__admins/auth/me` with the current bearer token.

To sign out, send `POST /api/collections/__admins/auth/logout` with the current bearer token. A `204` response confirms the Worker has revoked that session.

## Project docs

- [v0.1 product scope and release gates](docs/v0.1.md)
- [Architecture and dependency boundaries](docs/architecture.md)
- [Collection, auth, and migration contracts](docs/contracts.md)
- [Planned API rules compiler specification](docs/api-rules.md)
- [Contributing and verification](CONTRIBUTING.md)
- [Instructions for coding agents](AGENTS.md)
