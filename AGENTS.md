# Stackwick agent instructions

Read [v0.1 scope](docs/v0.1.md), [architecture](docs/architecture.md), [contracts](docs/contracts.md), and [contributing](CONTRIBUTING.md) before editing. These are the project specification; existing code is evidence, not permission to ignore an invariant. If they conflict, stop and raise the conflict before changing product behavior.

## Before changing code

- State one user-facing behavior and its acceptance test. Inspect the relevant code and tests first.
- For a behavior change, add one focused test, run it, and confirm it fails for the expected reason. Implement the smallest change that passes, then run the relevant checks and refactor without adding scope.
- Keep changes in one reviewable slice. Do not introduce packages, code generation, frameworks, global registries, or new Cloudflare services without documenting a concrete need and getting approval.

## Write for the next human

- Use feature-first modules, plain functions, explicit inputs and outputs, and named types at boundaries. Put validation and ownership rules in one place. Prefer searchable names over abstractions named `Manager`, `Engine`, or `Utils`.
- Keep request parsing and response mapping at the HTTP boundary. Do not pass a Hono context into domain logic. Keep D1 SQL visible and bind values. Resolve identifiers only from validated metadata.
- Explain non-obvious decisions and invariants, not individual lines. Commit reviewable sources, not vendor code, generated bundles, or compiled output.

## Commit each change

- Commit each coherent, verified change as soon as it is ready for review. Apply this to code and documentation, and keep unrelated work in separate commits.
- Review the staged diff and stage only files or hunks that belong to the change. Use a short imperative title with an accurate prefix, such as `feat: add a Worker liveness endpoint` or `docs: document local D1 setup`.
- Report the commit hashes and titles in the handoff. Local commits still require the reviews below before merge.

## Stop lines

- Never commit credentials, session material, operator account identifiers, or local data. Never target remote D1 by default or use production data in tests.
- No migrations on cold start or ordinary requests. No raw SQL API, raw credential/session edits, or hand-edited catalog rows. Superuser still goes through invariant-preserving operations.
- Never revise an applied migration, suppress a failing test to get green, or claim a command or deployment worked without running it.
- Auth, session, authorization, migration, dependency, and cloud deployment changes need independent review and maintainer approval before merge. Agents do not self-approve or merge their own work.

## Handoff

Report changed behavior, exact commands and observed results, what was not run, and any operational or migration impact. If the repository has no runnable tooling yet, say so; don't invent command names or verification results.
