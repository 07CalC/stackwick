# Architecture

Modular monolith. One deployable Worker, feature-first TypeScript modules, thin Hono routes, direct D1 SQL. The scaffold implements the Worker entry point and a read-only bootstrap check in `src/readiness/`. The remaining feature modules below describe the intended layout.

| Module | Owns | Does not own |
| --- | --- | --- |
| `src/worker.ts` | Wiring, bindings, route mounting | Domain logic, migration execution on startup |
| `src/collections/` | Collection catalog reads and collection HTTP routes | Admin credentials, record operations, publishing schema mutations |
| `src/records/` | Record routes, validation, projection, pagination, reads and writes, authorization handoff | Admin credentials, schema publishing |
| `src/auth/` | Auth identities, password verification, session issuance and revocation | Collection record permissions |
| `src/authorization/` | Operation policy and compiled SQL rule predicates | HTTP details, record payload parsing |
| `src/schema/` | JSON schema snapshots, validation, SQL compilation, revision checks and atomic apply | Dashboard state or cloud credentials |
| `src/platform/d1/` | D1-specific query/transaction mechanics | Product policy |
| `dashboard/` | Same-origin operator UI | Direct D1 access, second validation/authorization implementation |

## Collection API

Every collection, whether base, auth, or system, uses one collection API and the same authorization model. Collection kind and access rules apply invariants and permissions through the target collection; they do not add separate routes or operations. Authorization evaluates the resolved session context, the requested operation, and the collection's policy. v0.1 uses a fixed admin-only rule placeholder. Protected invariants apply to every caller.

Request middleware resolves the bearer token into a session context containing the auth collection and account record. The HTTP boundary extracts parameters, query values, and JSON, then maps typed record API results to responses. The record API applies authorization before running the catalog-scoped query. The authorization placeholder returns a SQL rule predicate, and the final record query includes that predicate so D1 evaluates the rule alongside the schema revision check. Future stored API rules compile to SQL when the rule is created and replace this placeholder predicate.

The shared collection record API dispatches auth account handling to the auth module, which owns email normalization, password verification, and private credential storage. Every collection, including `__admins`, uses the same live-admin placeholder rule and record write path. The applied catalog supplies the same response projection for account records and application records.

Record listing and lookup use one read path for all collection kinds. After authorization, the catalog supplies the table and the fields eligible for the response. The query selects those fields and the built-in record columns, with the same rule predicate applied before pagination.

Password login (`auth-with-password`), `me`, and logout use the same auth collection lookup for every account. The catalog identifies the auth table and its visible fields. The session stays scoped to that table and account. Operator authorization checks for a live session in the reserved system collection.

## Local and hosted boundaries

The local server runs the same Worker with simulated bindings. There is no separate dev backend. The standalone backend owns schema tooling and project scripts. The CLI repo should rely on the tagged project's documented command contract, not import Worker internals or carry a second schema compiler.

Deployment bootstraps the system schema before admin login exists. The dashboard reads fields and indexes from `__collections` and submits structured changes on **Save**. A schema import uses the same validation and SQL compiler to translate a JSON snapshot into supported changes against the destination catalog. The CLI delegates to the backend's schema implementation. Schema writes are explicit admin operations.

The operator dashboard is a React and TypeScript SPA at `/_/`. Vite builds the browser bundle and Wrangler packages it with the Worker. The SPA keeps the bearer token in memory and calls the same HTTP API as other clients.

Each apply commits the D1 schema and catalog with its bookkeeping in `__migrations`. The catalog supplies schema exports. The ledger tracks applied revisions and lets the backend reject reused apply IDs.
