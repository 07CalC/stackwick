# API and migration contracts

## Collection records

| Route | Method | Operation |
| --- | --- | --- |
| `/api/collections/:collection/records` | `GET` | List |
| `/api/collections/:collection/records` | `POST` | Create |
| `/api/collections/:collection/records/:id` | `GET` | View |
| `/api/collections/:collection/records/:id` | `PATCH` | Update |
| `/api/collections/:collection/records/:id` | `DELETE` | Delete |

- Validate create and update bodies against the applied collection catalog. Reject unknown fields and writes to server-managed fields. An omitted field in a `PATCH` retains its current value.
- Use one catalog-driven response projection wherever an endpoint returns a collection record. Allow explicitly public fields and the built-in `id`, `created_at`, and `updated_at` fields. Credential and session material are never public, including for superusers.
- Bound list sizes and default to `created_at DESC, id ASC`. The `id` tie-breaker gives a deterministic order when records share a timestamp.

## Auth and superusers

- `__admins` is a reserved system auth collection, using the same email/password authentication as ordinary auth collections. A server-resolved session identifies the collection and record; admin status never comes from a caller-supplied field or an email match.
- Superusers bypass collection API rules, can create more admins, and can inspect and revoke sessions. The system's schemas and invariants are not mutable through generic record updates. Use typed operations for credential, session, and schema changes. No API returns password verifiers or stored session verifiers or accepts caller-assigned session identities.
- First-admin setup requires an operator-provided secret and an atomic first-admin check. No seeded remote account. Use maintained password-storage implementations and verify chosen secure settings on the intended Workers plan. No password, verifier, or session credential in logs. Session expiry/revocation is enforced server-side; same-origin dashboard cookie writes need CSRF protection.
- Admin creation uses `POST /api/collections/__admins/records`. It requires a live admin session or the Worker setup secret while the admin collection is empty. The setup secret is a bearer credential scoped to this operation. The response is `201` with `{"created":true}`. A valid setup token used after an admin exists, or an attempt to reuse an admin email, yields `409`.
- Admin creation and `POST /api/collections/__admins/auth/login` take a JSON body with `email` and `password`. Email is trimmed and lowercased. Passwords are preserved as entered and require at least 15 Unicode code points and at most 1,024 UTF-8 bytes. Admin login returns `token` and `expiresAt` in Unix seconds. The bearer session lasts one hour.
- Admin creation also accepts an optional `name`. A supplied string is trimmed and must contain a non-whitespace character. Omission or `null` stores `null`, including for accounts created before this field was added.
- `GET /api/collections/__admins/auth/me` resolves the bearer session and returns its admin record using the collection response projection. The bootstrap admin catalog exposes `id`, `created_at`, `updated_at`, and `name`. An invalid or missing session yields `401`.
- `POST /api/collections/__admins/auth/logout` takes the current session as a bearer token and returns `204` after revoking it. Other sessions for the account stay active. A missing, expired, revoked, or invalid token yields `401`.
- Tests: same email in different auth collections is not the same principal; non-admin cannot act as an admin; admin can add an admin and revoke a session; first-admin bootstrap cannot be raced into multiple initial accounts; revocation makes the next request fail.
- `__sessions` is private auth storage. It indexes `(collection_name, record_id)` for account session operations and `expires_at` for cleanup. Session timestamps are integer Unix seconds, and a populated `revoked_at` marks a revoked session. The collection foreign key confirms a catalog entry exists. Auth logic must still resolve an auth collection and a live record in its table.

## Schema ownership

- `__collections` describes the applied state. `__migrations` is Stackwick's own append-only history with exact canonical migration payloads. Cloudflare bootstrap bookkeeping is separate.
- The catalog stores `fields` and `indexes` as JSON arrays of structured definitions. Built-in record columns are implicit. The `indexes` array describes explicitly managed indexes. Private auth columns and session storage stay outside the record catalog.
- A migration file carries a format version, stable ID, parent revision, and typed operations. Validate allowed operations and identifiers, compile deterministic SQL, and bind values. No arbitrary SQL, executable migration files, or direct metadata writes.
- Runtime flow is explicit **plan → apply → export**. Apply requires an admin and revalidates the expected parent **within** the atomic write. An outdated plan or a repeated ID with different content must not take effect; a retry of identical applied content must not reapply DDL.
- DDL, catalog updates, and the migration ledger commit or roll back together. A useful revision check must actually abort the write on a mismatch. Verify failure and competing writers on real D1 before calling this safe.
- Catalog export produces a snapshot or a diff against a known baseline; history export round-trips the original canonical payload. Diverging local and remote histories stop for review rather than overwriting each other. Keep records, credentials, admin accounts, and sessions out of both outputs.

References: [PocketBase collections](https://pocketbase.io/docs/collections/), [PocketBase migrations](https://pocketbase.io/docs/js-migrations/), and [Cloudflare D1 atomic batches](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch).
