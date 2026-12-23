# Stackwick

An open-source backend you deploy to your own Cloudflare account.

**Status** · Early v0.1 scaffold with a Worker, D1 bootstrap, readiness, admin account creation, and admin session endpoints. Other collection operations are pending. v0.1 is a proof of concept for development use.

Stackwick puts collections, auth, a REST API, and a small operator dashboard behind one Cloudflare Worker and one D1 database. Operators own their deployment; Stackwick does not run a control plane for it. The backend is standalone. The separate CLI is optional and delegates to the backend project's tools.

## Run locally

Use Node.js `24.18.0` and Bun `1.3.14`.

```sh
bun install --frozen-lockfile
bun run db:migrate:local
bun run dev
```

`GET http://localhost:8787/api/health` returns `200` with `{"status":"ok"}` whenever the Worker can serve requests. `GET http://localhost:8787/ready` returns `200` with `{"ready":true}` after the bootstrap migrations and `503` with `{"ready":false}` if the required schema is missing or D1 is unavailable. Run `bun run db:migrate:local` again to upgrade an existing local database. Run `bun run test` for the local Worker tests or `bun run check` for formatting, lint, strict TypeScript, tests, and the dry-run Worker build.

## Cloudflare deployment

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/stackwick/stackwick)

The button targets the backend repository and is pending a clean-account smoke test. In the Cloudflare setup screen, verify the selected account and D1 database before authorizing the build. For manual deployment, see [Contributing](/CONTRIBUTING.md#manual-cloudflare-target).

## Create the first admin

After D1 is ready, set a random, URL-safe `STACKWICK_SETUP_SECRET` in the gitignored `.dev.vars` file for local development and restart the Worker. On a deployed Worker, configure it as a Worker secret.

Send `POST /api/collections/__admins/records` with `Authorization: Bearer <setup-secret>` and a JSON body containing `email` and `password`. Use a password with at least 15 characters and at most 1,024 UTF-8 bytes. A successful request returns `201` with `{"created":true}`. Once an admin exists, requests using the setup secret return `409`. Remove the setup secret after creation.

To create another admin, sign in at `POST /api/collections/__admins/auth/login` with your admin email and password. Use the returned session token as the bearer token on the same record creation endpoint, with the new admin's email and password in the body.

Admin creation accepts an optional `name` alongside `email` and `password`. To read the signed-in admin's record, including their name, send `GET /api/collections/__admins/auth/me` with the current bearer token.

To sign out, send `POST /api/collections/__admins/auth/logout` with the current bearer token. A `204` response confirms the Worker has revoked that session.

## Project docs

- [v0.1 product scope and release gates](docs/v0.1.md)
- [Architecture and dependency boundaries](docs/architecture.md)
- [Auth and migration contracts](docs/contracts.md)
- [Contributing and verification](CONTRIBUTING.md)
- [Instructions for coding agents](AGENTS.md)
