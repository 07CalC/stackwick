# Architecture

Modular monolith. One deployable Worker, feature-first TypeScript modules, thin Hono routes, direct D1 SQL. The scaffold implements the Worker entry point and a read-only bootstrap check in `src/readiness/`. The remaining feature modules below describe the intended layout.

| Module | Owns | Does not own |
| --- | --- | --- |
| `src/worker.ts` | Wiring, bindings, route mounting | Domain logic, migration execution on startup |
| `src/collections/` | Catalog reads, record validation and operations | Admin credentials, publishing schema mutations |
| `src/auth/` | Auth identities, password verification, session issuance and revocation | Collection record permissions |
| `src/authorization/` | Fixed operation rules and superuser bypass | HTTP details, SQL construction |
| `src/schema/` | Migration format, validation, SQL compilation, apply and export | Dashboard state or cloud credentials |
| `src/platform/d1/` | D1-specific query/transaction mechanics | Product policy |
| `dashboard/` | Same-origin operator UI | Direct D1 access, second validation/authorization implementation |

## Collection API

A create-record request reaches one route regardless of client. The HTTP boundary validates input and resolves the session. Collection and operation are checked by authorization. The collection operation validates writable fields and sends bound values to D1. The route maps the result to HTTP. An operator session bypasses operation rules, not protected invariants. Preserve this path when user-editable rules arrive; future row-constrained rules must constrain queries before pagination, not filter response pages.

The shared create-record route dispatches auth account creation to the auth module, which owns password handling. For `__admins`, the write checks for a live admin session, or atomically checks that the collection is empty when the caller presents the Worker setup secret. The applied catalog supplies the same response projection for account records and application records.

## Local and hosted boundaries

The local server runs the same Worker with simulated bindings. There is no separate dev backend. The standalone backend owns schema tooling and project scripts. The CLI repo should rely on the tagged project's documented command contract, not import Worker internals or carry a second schema compiler.

Deployment bootstraps the system schema before admin login exists. After bootstrap, admins save structured changes through an explicit schema write operation. The dashboard displays fields and indexes from the applied catalog and submits changes on **Save**. The Worker validates and compiles the changes within that request. Record requests, imports, and cold starts leave the schema intact.
