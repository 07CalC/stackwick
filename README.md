# Stackwick

An open-source backend you deploy to your own Cloudflare account.

**Status:** Documentation and design only. v0.1 is a proof of concept, not for production use. There is no working deploy button or runnable application yet.

Stackwick puts collections, auth, a REST API, and a small operator dashboard behind one Cloudflare Worker and one D1 database. Operators own their deployment; Stackwick does not run a control plane for it. The backend is standalone. The separate CLI is optional and delegates to the backend project's tools.

- [v0.1 product scope and release gates](docs/v0.1.md)
- [Architecture and dependency boundaries](docs/architecture.md)
- [Auth and migration contracts](docs/contracts.md)
- [Contributing and verification](CONTRIBUTING.md)
- [Instructions for coding agents](AGENTS.md)
