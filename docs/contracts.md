# API and migration contracts

## Collection records

A collection has a name, a kind, typed field definitions, and managed indexes. Every collection catalog injects built-in `id`, `created_at`, and `updated_at` fields; auth collections also inject `email` and `password_verifier`. The applied catalog defines the writable fields and the fields visible in record responses. Each collection maps to a D1 table.

| Kind | Records | API operations |
| --- | --- | --- |
| Base | Application data | Record CRUD |
| Auth | Accounts scoped to the collection | Record CRUD, email/password login, `me`, logout |

Every record route applies to every collection in the catalog, including auth collections and system collections such as `__admins`. Collection kind and access rules determine invariants and authorization; they do not select a separate route or method.

| Route | Method | Operation |
| --- | --- | --- |
| `/api/collections/:collection/records` | `GET` | List |
| `/api/collections/:collection/records` | `POST` | Create |
| `/api/collections/:collection/records/:id` | `GET` | View |
| `/api/collections/:collection/records/:id` | `PATCH` | Update |
| `/api/collections/:collection/records/:id` | `DELETE` | Delete |

- Validate create and update bodies against the applied collection catalog. Reject unknown fields and writes to server-managed fields. Managed built-in and auth storage fields stay in the catalog but are owned by the record and auth modules, not writable as application fields. An omitted field in a `PATCH` retains its current value.
- Use one catalog-driven response projection wherever an endpoint returns a collection record. It returns `id` and present fields with `hidden: false`; auth credential storage is always private. Hidden field values stay in storage and outside record responses, including for superusers. System collections lock field visibility.
- Record creation returns `201` with the projected record. An omitted field uses its declared default, or `null` if nullable and no default is declared. An explicit `null` is allowed only on nullable fields. Missing required values, failing checks, type mismatches, unknown fields, and caller-assigned IDs or generated fields yield `400`. Integer values must be safe JSON integers. Unique-index conflicts yield `409`. Auth collections accept `email` and `password` in the same object as described under Auth.
- Bound list sizes and default to `created_at DESC, id ASC` when `created_at` exists, or `id ASC` otherwise.

### Create a record

`POST /api/collections/:collection/records` applies the stored `create` rule to the validated candidate row in the insert statement. An unset rule or a system collection requires a live superuser session, except that the stored `__admins.create` rule is also evaluated for callers without a live admin session. The stored policy uses `empty(__admins)` to permit the first admin without a session only while `__admins` is empty; the insert checks emptiness atomically, so concurrent setup attempts create at most one admin and later unauthenticated attempts return `401`. Live superusers bypass application rules. A denied insert returns `401`. Send a JSON object keyed by field name. Auth collections apply the same email normalization, password validation, and private credential storage described under Auth. Unknown collections yield `404` for superusers and `401` for other callers.

### List records

`GET /api/collections/:collection/records` applies the stored `list` rule before counting and pagination. An unset rule or a system collection requires a live superuser session. Live superusers bypass application rules. It accepts positive integer `page` and `perPage` query parameters, defaulting to `1` and `25`. Page size is limited to `100`. Invalid pagination yields `400`. Unknown collections yield `404` for superusers and `401` for other callers.

The response is `{ page, perPage, totalItems, totalPages, items }`. `items` holds the projected records. A page beyond the last page returns an empty `items` array and the collection's totals. An empty collection has zero total pages. A schema save that overlaps the list request can yield `409`. Retry the list against the updated schema.

### View a record

`GET /api/collections/:collection/records/:id` applies the stored `view` rule. An unset rule or a system collection requires a live superuser session. Live superusers bypass application rules. A visible record returns `200` with the projected record; a missing or rule-hidden record returns `404` with `record_not_found`. Unknown collections yield `404` for superusers and `401` for other callers. A schema save that overlaps the lookup can yield `409`. Retry against the updated schema.

### Update a record

`PATCH /api/collections/:collection/records/:id` applies the stored `update` rule to the existing and candidate rows in the update statement. An unset rule or a system collection requires a live superuser session. Live superusers bypass application rules. Send a JSON object with at least one field and at most 8 KiB. An explicit `null` clears a nullable field. Omitted writable fields retain their values. The Worker refreshes any `onCreateAndUpdate` fields and returns `200` with the projected record. Only live superusers can change an auth record's email or password; application fields follow the collection rule.

Invalid bodies yield `400`. Unknown collections yield `404` for superusers and `401` for other callers. Missing records and records denied by the `update` rule both yield `404` with `record_not_found`. A unique-index conflict or overlapping schema save can yield `409` with `update_conflict`. The record is unchanged after a rejected update.

### Delete a record

`DELETE /api/collections/:collection/records/:id` applies the stored `delete` rule in the delete statement. An unset rule or a system collection requires a live superuser session. Live superusers bypass application rules. A successful deletion returns `204` with an empty body. Unknown collections yield `404` for superusers and `401` for other callers. Missing records and records denied by the `delete` rule both yield `404` with `record_not_found`. An overlapping schema save can yield `409` with `schema_conflict`. System collection invariants still apply, including preventing deletion of the last `__admins` record; that attempt yields `409` with `last_admin`.

## Auth and superusers

- A server-resolved session identifies an auth collection and a live account record. A session for the reserved system auth collection `__admins` grants superuser authority. Ordinary auth sessions are limited to their own account and session operations in v0.1.
- Superusers bypass collection API rules and may manage records, add admins, create ordinary auth accounts, and inspect and revoke sessions. They use the same collection routes for records and schema changes and typed operations for credential and session changes. The server assigns session identities and keeps credential and session verifiers private. System collection invariants apply to every request, including superuser requests.
- Creating an admin requires a live admin session once an admin exists. No remote account is created. The first admin can be created without a session only while `__admins` is empty: the `__admins.create` rule installed by migration `0009` evaluates `empty(__admins)` in the insert statement, so setup is atomic and closes after the first admin. The last admin cannot be deleted. Use maintained password-storage implementations and verify chosen secure settings on the intended Workers plan. No password, verifier, or session credential in logs. Session expiry/revocation is enforced server-side; same-origin dashboard cookie writes need CSRF protection.
- Admin records use the same collection routes as any other collection. `POST /api/collections/__admins/records` follows auth collection creation with a live admin session, or creates the first admin while `__admins` is empty, and returns `201` with the projected admin record. An attempt to reuse a normalized admin email yields `409`. Admin records are listed, viewed, updated, and deleted through the same collection record routes as any other collection. Deleting the last admin yields `409` with `last_admin`.
- Account creation and login require `email` and `password`. Email is trimmed and lowercased and capped at 254 UTF-16 code units by the shared credential parser. Account creation and email changes also apply catalog checks on the normalized email. New passwords are preserved as entered and validated against the collection's `password.checks.minLength` and `maxLength`, which default to 6 and 256 Unicode code points. Password sign-in verifies the existing credential without applying newer catalog checks, so a policy change does not lock out existing accounts.
- `POST /api/collections/:collection/auth-with-password` takes a JSON body with `email` and `password` and returns `token` and `expiresAt` in Unix seconds. The bearer session lasts one hour and belongs to the account in the requested auth collection. Malformed credentials yield `400`, incorrect credentials yield `401`, and a missing collection or a base collection yields `404`.
- The `__admins` catalog requires a `name` text field on creation. Migration `0011` sets catalog `maxLength` checks of 120 Unicode code points for `name` and 254 for `email`. Missing, null, non-string, or overlong names yield `invalid_record`. The migration does not rewrite existing admin values; accounts with a null name can still sign in and receive `name: null` from `me`.
- Ordinary account provisioning uses `POST /api/collections/:collection/records`. It follows the collection's create policy and requires a live admin session by default. Send `email` and `password` alongside the application fields in the same JSON object. The Worker applies the same credential validation and field rules to every auth collection, including `__admins`. It returns `201` with the projected record. Email, password, and the stored verifier stay private. Invalid credentials yield `400` with `invalid_credentials`; invalid application fields yield `400` with `invalid_record`. Reusing a normalized email within the same collection yields `409`.
- `GET /api/collections/:collection/auth/me` resolves a live bearer session for the requested auth collection and returns the session's account using the collection response projection. The bootstrap admin catalog exposes `id`, `created_at`, `updated_at`, and `name`. Missing, expired, revoked, or invalid sessions yield `401`, as do sessions from another collection. A missing collection or a base collection yields `404`. A schema save that overlaps an account lookup can yield `409` with `schema_conflict`.
- `POST /api/collections/:collection/auth/logout` takes the current session as a bearer token and returns `204` after revoking it. The next authenticated request using that token yields `401`. Other sessions for the account stay active. Missing, expired, revoked, or invalid tokens yield `401`, as do tokens from another collection. A missing collection or a base collection yields `404`.
- Tests: record creation requires a live admin session for every collection, including `__admins`; same email in different auth collections is not the same principal; non-admin cannot act as an admin; admin can add an admin and revoke a session; revocation makes the next request fail; system collection schemas remain read-only.
- `__sessions` is private auth storage. It indexes `(collection_name, record_id)` for account session operations and `expires_at` for cleanup. Session timestamps are integer Unix seconds, and a populated `revoked_at` marks a revoked session. The collection foreign key confirms a catalog entry exists. Auth logic must still resolve an auth collection and a live record in its table.

## Schema ownership

- `__collections` is the source of truth for the applied schema and for exports. `__migrations` records the ID and parent revision of each successful apply. Cloudflare bootstrap bookkeeping is separate.
- The catalog stores `fields` and `indexes` as JSON arrays of structured definitions. Collection creation injects `id`, generated `created_at` and `updated_at`, and, for auth collections, `email`, `password_verifier`, and a catalog-only `password` input definition. Migration `0010` adds the storage definitions, and `0012` adds the password input definition. The `indexes` array describes explicitly managed indexes. Session storage stays outside the record catalog, and auth credential columns are excluded from writable record fields and record responses.
- System collection metadata is read-only for every API caller, including superusers. After migration `0008`, the database also rejects edits, deletion, or replacement of system catalog rows. Migration `0009` initializes all five `__admins` rules once; a system definition change requires a versioned migration. This does not affect operations on records inside a system collection.
- A schema export is a versioned JSON snapshot of application collection definitions, including their kinds, fields, and indexes. System collections come from bootstrap. Records, accounts, credentials, and sessions stay in their original instance.
- An explicit admin save or snapshot import creates or updates schema in one request. For imports, compare the snapshot against the destination catalog and derive supported operations. Preserve destination-only collections, fields, and indexes. Reject definitions that conflict with existing schema. Supported operations create a base or auth collection, add a nullable field, or add an index. Direct schema edits can also remove application fields and their dependent indexes.
- Each apply has a stable ID and an expected destination revision. The Worker owns SQL and metadata writes. It validates operations and identifiers, compiles deterministic SQL, and binds values. Revalidate the expected revision **within** the atomic write. Return `409` for a stale revision or any reused apply ID. The client can refresh the catalog to check the outcome of an uncertain save.
- DDL, catalog updates, and the migration ledger commit or roll back together. A useful revision check must actually abort the write on a mismatch. Verify failure and competing writers on real D1 before calling this safe. [Cloudflare D1 atomic batches](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch)

### Read the collection catalog

Both routes require a live admin session. `GET /api/collections` returns `{ revision, collections }` with definitions ordered by collection name. `GET /api/collections/:collection` returns `{ revision, collection }` for one collection, or `404` for an unknown name. The revision and definitions come from the same database read. Use the returned revision as `parentRevision` when saving schema changes.

Each definition includes `name`, `kind`, `fields`, `indexes`, and the boolean `isSystem`. The catalog includes `__admins` with `isSystem: true` so admin clients can display its schema as read-only.

### Export the current schema

`GET /api/collections?format=snapshot` requires a live admin session and returns JSON with `version: 1` and a `collections` array. Each entry contains `name`, `kind`, `fields`, and `indexes`. Fields include `hidden` and any configured attributes. Only application collections are included, ordered by name. An instance with only system collections exports an empty array.

### Import a schema snapshot

`POST /api/collections?format=snapshot` requires a live admin session. Send an apply `id`, the destination `parentRevision`, and the exported JSON object as `snapshot`. The request body limit is 1 MiB. Version 1 requires complete base and auth definitions, including `id`, required auth fields, and a boolean `hidden` on every field. Creating a collection through import uses the snapshot's field list exactly, including any absent timestamp fields. Other snapshot versions yield `400`.

The Worker creates missing collections and adds compatible nullable fields and indexes to existing ones in one atomic save. Existing records and destination-only definitions are preserved. The response is `200` with `{ revision, applied: true }` after a write, or `{ revision, applied: false }` if the snapshot requires no changes. An unchanged import leaves the revision intact and uses no ledger entry. Invalid snapshots yield `400`. Conflicting definitions, stale revisions, and reused apply IDs yield `409`.

### Create a collection

`POST /api/collections` requires an admin session and takes:

```json
{
  "id": "create-notes",
  "parentRevision": "root",
  "name": "notes",
  "kind": "base",
  "fields": [{ "name": "title", "type": "text", "required": true, "hidden": false }],
  "indexes": [{ "name": "idx_notes_title", "fields": ["title"], "unique": false }]
}
```

Use `root` before the first runtime schema apply. A successful create returns `201` with the applied `collection` and its `revision`, which is the apply ID. Invalid definitions yield `400`. Names of collections, fields, and indexes use lowercase letters, digits, and underscores, starting with a letter. Reserved database and record names are rejected. Index names are unique within the database, and indexes can reference built-in or declared fields.

Fields support `text`, `integer`, `real`, and `boolean`. Omitted `fields` or `indexes` are empty before injection. Field flags `required` and `hidden` and index flag `unique` default to `false` for application fields and indexes. A legacy `public` flag yields `400`.

Application field attributes:

| Attribute | Meaning |
| --- | --- |
| `default` | A scalar of the field's type, or `null` for a nullable field. It must pass all checks and applies only when a create request omits the field. Create rules see the resolved value. |
| `checks.oneOf` | A nonempty array of distinct, non-null values of the field's type. |
| `checks.min`, `checks.max` | Inclusive numeric bounds; integers require safe integer bounds. |
| `checks.minLength`, `checks.maxLength` | Inclusive text lengths in Unicode code points. |
| `description` | Optional text for catalog consumers. |
| `generated` | On a `text` field, `onCreate` assigns a UTC ISO timestamp on insert; `onCreateAndUpdate` also refreshes it on update. Cannot be combined with `default` or `checks`. |

Checks apply to non-null values on create and update. Defaults and checks are enforced by the Worker when converting a record request to stored values. The default `created_at` and `updated_at` fields use `onCreate` and `onCreateAndUpdate`, respectively.

Use `kind: "auth"` to create an account collection. The Worker creates private `email` and `password_verifier` columns and enforces email uniqueness within the collection. Auth collections reserve the field names `email`, `password`, and `password_verifier` for account operations; base collections may use those names for ordinary application fields. Catalog and snapshot definitions contain the managed and application fields and explicitly managed indexes.

For a custom password policy, include `{ "name": "password", "type": "text", "required": true, "hidden": true, "checks": { "minLength": 12, "maxLength": 128 } }`. This definition accepts only length checks, with a positive minimum; it has no database column and cannot be indexed, referenced by API rules, or returned with records.

### Update a collection

`PATCH /api/collections/:collection` takes an apply `id`, the current `parentRevision`, and the complete edited `fields` and `indexes` arrays. `id` and auth collections' `email`, `password`, and `password_verifier` cannot be removed or redefined incompatibly. Existing fields may change `default`, `description`, and `hidden` where supported; omitting `hidden` preserves it. Changing the default affects future creates only. Existing field types, nullability, checks, and generation modes cannot be changed, except that non-system auth collections may update `password` length checks for future password writes. New fields must be nullable, with no backfill. This rule also applies to new generated fields.

Fields other than the protected ID and auth storage fields can be removed, including `created_at` and `updated_at`. Remove indexes that reference a dropped field in the same save; the Worker drops them before dropping the column. Removing an index by itself is unsupported. Rules must still compile against the resulting catalog; a save can clear or adjust a rule on the edited collection together with the field removal.

Success returns `200` with the updated `collection` and `revision`. An unchanged definition, an unsupported edit, or removal of a protected field yields `400`. System collection definitions are read-only through this API. An unknown collection yields `404`. A stale revision, reused apply ID, or index conflict yields `409`. A failed save preserves the previous schema and records.
