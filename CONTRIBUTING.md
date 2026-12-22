# Contributing to Stackwick

This repository starts with design documents. There is no local run, test, or deploy command until the first Worker slice adds it. That change must document prerequisites, pinned toolchain setup, how to start locally, how to run focused and full checks, and how to identify the Cloudflare account and database being targeted. A human must be able to do all of that without an agent or the optional Stackwick CLI.

## Working on a change

1. Read the relevant [contracts](docs/contracts.md) and state expected behavior in the PR.
2. Add a behavior test where possible. Capture its expected failure before the change and its pass after the change.
3. Keep unrelated restructuring out of the diff. Update affected docs and release notes alongside behavior changes.
4. Include exact check commands and results, deployment or migration impact, and anything not verified. Request independent review for sensitive changes.

## Test at the right boundary

| Boundary | Required evidence once tooling exists |
| --- | --- |
| Pure schema validation, compilation, and authorization decisions | Focused unit tests with invalid as well as valid inputs |
| HTTP, authentication, and persistence | Worker integration tests against locally simulated D1 using committed bootstrap migrations; don't mock D1 for a transaction test |
| Cloudflare provisioning, concurrent schema applies, and actual deployment | Smoke tests against a disposable remote Worker and D1 instance; local success does not replace these |
| Dashboard | Browser smoke test through the same API used by other clients |

Before the first implementation merge, add a root check for formatting, lint, strict TypeScript, tests, and a standalone Worker build. Add an import-boundary check when the feature modules exist. Before release, a clean Cloudflare account must pass the [remote gates](docs/v0.1.md#release-gates). These checks are requirements, not claims that GitHub branch protection or CI is already installed.
